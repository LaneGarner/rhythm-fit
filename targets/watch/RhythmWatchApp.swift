import CoreLocation
import HealthKit
import WatchConnectivity
import SwiftUI
import UserNotifications

@main
struct RhythmWatchApp: App {
    @WKApplicationDelegateAdaptor(WorkoutController.self) private var workout

    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            WorkoutView(workout: workout)
                .onChange(of: scenePhase, initial: true) { _, phase in
                    workout.updateRouteLocation(isActive: phase == .active)
                }
        }
    }
}

struct CurrentSet: Decodable {
    var key: String?
    var title: String?
    var detail: String?
    var number: Int?
    var totalSets: Int?

    var setLabel: String? {
        guard let number else { return nil }
        if let totalSets { return "Set \(number) of \(totalSets)" }
        return "Set \(number)"
    }
    var timerLabel: String?
    var remaining: Int?
    var deadline: Double?
}

struct ActivityTimerState: Codable {
    var activityId: String
    var setId: String
    var title: String
    var duration: Double
    var elapsed: Double
    var isRunning: Bool
    var startedAt: Double?
    var revision: String
    var completed: Bool?

    func elapsedSeconds(at date: Date = .now) -> Double {
        min(duration, max(0, floor(isRunning && startedAt != nil
            ? (date.timeIntervalSince1970 * 1000 - startedAt!) / 1000 : elapsed)))
    }
}

struct ActivityTimerSnapshot: Decodable {
    var version: Int
    var sentAt: Double?
    var timer: ActivityTimerState?
    var acknowledgedActionIds: [String]
}

struct ActivityTimerAction: Codable {
    var version = 1
    var id: String
    var baseRevision: String
    var activityId: String
    var setId: String
    var command: String
    var at: Double
    var elapsed: Double
}

// Persist the timer, outbox, and ordering token together so an interruption
// cannot save optimistic state without the corresponding offline action.
struct ActivityTimerReplica: Codable {
    var timer: ActivityTimerState?
    var actions: [ActivityTimerAction] = []
    var lastSnapshotAt: Double?

    mutating func receive(_ snapshot: ActivityTimerSnapshot) -> Bool {
        guard snapshot.version == 1 else { return false }
        if let sentAt = snapshot.sentAt {
            guard sentAt.isFinite, lastSnapshotAt == nil || sentAt > lastSnapshotAt! else { return false }
            lastSnapshotAt = sentAt
        } else if lastSnapshotAt != nil {
            return false
        }
        let acknowledged = Set(snapshot.acknowledgedActionIds)
        actions.removeAll { acknowledged.contains($0.id) }
        // A pending local chain remains authoritative until its base changes
        // on the phone or the phone acknowledges every action in that chain.
        if actions.first == nil || snapshot.timer?.revision != actions.first?.baseRevision {
            timer = snapshot.timer
        }
        return true
    }
}

struct TimerCompletionPolicy {
    enum AppState {
        case active
        case inactive
        case background
    }

    enum Decision {
        case playInAppHaptic
        case deferToSystemNotification
        case doNothing
    }

    static let graceInterval: TimeInterval = 2

    static func decision(deadline: TimeInterval, now: TimeInterval, appState: AppState,
        workoutSessionIsRunningOrPaused: Bool, alreadyDelivered: Bool) -> Decision {
        guard !alreadyDelivered else { return .doNothing }
        guard now >= deadline else { return .deferToSystemNotification }
        guard now <= deadline + graceInterval else { return .doNothing }
        if appState == .active || workoutSessionIsRunningOrPaused {
            return .playInAppHaptic
        }
        return .deferToSystemNotification
    }

    enum Replacement {
        case cancel
        case awaitDeadline
        case playInAppHaptic
        case keepSystemNotification
        case doNothing
    }

    // Paired clocks can differ slightly, and the phone's end-of-timer snapshot
    // can arrive just before the Watch reaches the same deadline.
    static let clockTolerance: TimeInterval = 0.5

    // Decides what a scheduled completion becomes when its timer state is
    // replaced. `reachedEnd` is nil when the new state no longer reports this
    // timer's progress (cleared, completed, or a different timer).
    static func replacement(deadline: TimeInterval, now: TimeInterval, reachedEnd: Bool?,
        appState: AppState, workoutSessionIsRunningOrPaused: Bool,
        alreadyDelivered: Bool) -> Replacement {
        guard !alreadyDelivered else { return .doNothing }
        guard reachedEnd ?? (now >= deadline - clockTolerance) else { return .cancel }
        guard now >= deadline else { return .awaitDeadline }
        switch decision(deadline: deadline, now: now, appState: appState,
            workoutSessionIsRunningOrPaused: workoutSessionIsRunningOrPaused,
            alreadyDelivered: false) {
        case .playInAppHaptic: return .playInAppHaptic
        case .deferToSystemNotification: return .keepSystemNotification
        case .doNothing: return .doNothing
        }
    }
}

// A phone session end targets the workout whose start was requested before it,
// so a late or repeated delivery never ends a newer workout, and an end that
// arrives while a workout is still starting is applied once it starts.
struct SessionEndPolicy {
    enum Decision {
        case wait
        case finish
        case discard
    }

    static func decision(requestedAt: Double, workoutRequestedAt: Double?, busy: Bool) -> Decision {
        guard !busy else { return .wait }
        guard let workoutRequestedAt, requestedAt >= workoutRequestedAt else { return .discard }
        return .finish
    }
}

@MainActor
final class WorkoutController: NSObject, ObservableObject, WKApplicationDelegate, HKWorkoutSessionDelegate, CLLocationManagerDelegate, WCSessionDelegate, UNUserNotificationCenterDelegate {
    @Published var title = "Strength training"
    @Published var isStrength = true
    @Published var startedAt: Date?
    @Published var pausedAt: Date?
    @Published var saved = false
    @Published var error: String?
    @Published var busy = false {
        didSet { if oldValue && !busy { applySessionEnd() } }
    }
    @Published var currentSet: CurrentSet? {
        didSet { scheduleRestCompletion() }
    }
    @Published var completing = false
    @Published var activityTimer: ActivityTimerState?
    @Published var timerSyncPending = false
    private var timerActions: [ActivityTimerAction] = []

    private struct TimerCompletion {
        var id: String
        var timerKey: String
        var deadline: TimeInterval
        var notificationID: String?
        var task: Task<Void, Never>?
    }
    private var activityCompletion: TimerCompletion?
    private var restCompletion: TimerCompletion?
    // Completions whose timer state ended at its deadline; they still need
    // (or just received) their single buzz.
    private var endingCompletions: [TimerCompletion] = []
    private var finishedCompletions: [(id: String, timerKey: String, deadline: TimeInterval)] = []
    private var lastTimerSnapshotAt: Double?
    private var lastTimerTransferSignature: String?
    private let timerNotificationKey = "Rhythm.watchActivityTimerNotification"
    private nonisolated static let timerNotificationRevisionKey = "Rhythm.watchActivityTimerRevision"
    private let timerStateKey = "Rhythm.watchActivityTimer"
    private let timerActionsKey = "Rhythm.watchActivityTimerActions"

    private func saveActivityTimer() {
        let replica = ActivityTimerReplica(timer: activityTimer, actions: timerActions,
            lastSnapshotAt: lastTimerSnapshotAt)
        if let data = try? JSONEncoder().encode(replica) {
            UserDefaults.standard.set(data, forKey: timerStateKey)
        }
        timerSyncPending = !timerActions.isEmpty
    }

    private func receiveActivityTimer(_ json: String) {
        guard let snapshot = try? JSONDecoder().decode(ActivityTimerSnapshot.self, from: Data(json.utf8)) else { return }
        var replica = ActivityTimerReplica(timer: activityTimer, actions: timerActions,
            lastSnapshotAt: lastTimerSnapshotAt)
        guard replica.receive(snapshot) else { return }
        activityTimer = replica.timer
        timerActions = replica.actions
        lastTimerSnapshotAt = replica.lastSnapshotAt
        scheduleTimerCompletion()
        saveActivityTimer()
        publishTimerActions(transfer: false)
    }

    func controlActivityTimer(_ command: String) {
        guard var timer = activityTimer, timer.completed != true,
              ["start", "pause", "resume", "stop"].contains(command) else { return }
        let now = Date().timeIntervalSince1970 * 1000
        let elapsed = command == "start" ? 0 : timer.elapsedSeconds()
        let action = ActivityTimerAction(id: UUID().uuidString,
            baseRevision: timer.revision, activityId: timer.activityId,
            setId: timer.setId, command: command, at: now, elapsed: elapsed)
        timerActions.append(action)
        timer.revision = action.id
        timer.elapsed = elapsed
        timer.isRunning = command == "start" || command == "resume"
        timer.startedAt = timer.isRunning ? now - elapsed * 1000 : nil
        if command == "stop" { timer.completed = true }
        activityTimer = timer
        saveActivityTimer()
        scheduleTimerCompletion()
        publishTimerActions(transfer: true)
    }

    private func publishTimerActions(transfer: Bool) {
        guard WCSession.isSupported(), WCSession.default.activationState == .activated else { return }
        // Keep each connectivity payload below its size limit; later actions
        // remain persisted and are sent after acknowledgments drain this prefix.
        let batch = Array(timerActions.prefix(32))
        let values = batch.compactMap { action in
            (try? JSONEncoder().encode(action)).flatMap { String(data: $0, encoding: .utf8) }
        }
        let update: [String: Any] = ["activityTimerActions": values]
        var context = WCSession.default.applicationContext
        context["activityTimerActions"] = values
        try? WCSession.default.updateApplicationContext(context)
        if WCSession.default.isReachable {
            WCSession.default.sendMessage(update, replyHandler: nil)
        }
        let signature = batch.map(\.id).joined(separator: ",")
        if transfer && !values.isEmpty && signature != lastTimerTransferSignature {
            WCSession.default.transferUserInfo(update)
            lastTimerTransferSignature = signature
        }
    }

    private func scheduleTimerCompletion() {
        let timer = activityTimer
        replaceCompletion(\.activityCompletion, id: timer?.revision,
            timerKey: timer.map { "activity:\($0.activityId):\($0.setId)" },
            deadline: timer.flatMap { timer in
                timer.isRunning ? timer.startedAt.map { ($0 + timer.duration * 1000) / 1000 } : nil
            },
            reachedEnd: timer.flatMap { $0.isRunning ? nil : $0.elapsed >= $0.duration },
            notificationBody: timer?.title)
    }

    private func scheduleRestCompletion() {
        let rest = currentSet.flatMap { set -> (key: String, deadline: TimeInterval)? in
            guard set.timerLabel == "Rest timer", let key = set.key, let deadline = set.deadline else { return nil }
            return (key, deadline / 1000)
        }
        // Rest timers run only during a workout session, which keeps the app
        // running for the in-app haptic, so they need no notification.
        replaceCompletion(\.restCompletion, id: rest.map { "rest:\($0.key):\($0.deadline)" },
            timerKey: rest.map { "rest:\($0.key)" }, deadline: rest?.deadline,
            reachedEnd: nil, notificationBody: nil)
    }

    private func replaceCompletion(_ slot: ReferenceWritableKeyPath<WorkoutController, TimerCompletion?>,
        id: String?, timerKey: String?, deadline: TimeInterval?, reachedEnd: Bool?,
        notificationBody: String?) {
        let now = Date().timeIntervalSince1970
        if let current = self[keyPath: slot] {
            guard current.id != id || current.timerKey != timerKey || current.deadline != deadline else { return }
            self[keyPath: slot] = nil
            let sameTimer = current.timerKey == timerKey
            if sameTimer, let deadline, deadline > now,
               abs(deadline - current.deadline) <= TimerCompletionPolicy.clockTolerance {
                // The same run re-synced under a new revision; the new schedule takes over.
                cancelCompletion(current)
            } else {
                endCompletion(current, reachedEnd: sameTimer ? reachedEnd : nil, now: now)
            }
        }
        guard let id, let timerKey, let deadline, deadline > now,
              !isFinished(id: id, timerKey: timerKey, deadline: deadline) else { return }
        var completion = TimerCompletion(id: id, timerKey: timerKey, deadline: deadline,
            notificationID: notificationBody == nil ? nil
                : "rhythm.activityTimer.complete.\(UUID().uuidString)")
        completion.task = Task { [weak self] in
            try? await Task.sleep(for: .seconds(deadline - Date().timeIntervalSince1970))
            guard !Task.isCancelled, let self else { return }
            self.completionDeadlineReached(id: id)
        }
        self[keyPath: slot] = completion
        if let notificationBody { scheduleCompletionNotification(completion, body: notificationBody) }
    }

    private func endCompletion(_ completion: TimerCompletion, reachedEnd: Bool?, now: TimeInterval) {
        endingCompletions.removeAll { $0.deadline < now - 60 }
        switch TimerCompletionPolicy.replacement(deadline: completion.deadline, now: now,
            reachedEnd: reachedEnd, appState: timerCompletionAppState,
            workoutSessionIsRunningOrPaused: workoutSessionIsRunningOrPaused,
            alreadyDelivered: isFinished(completion)) {
        case .cancel:
            cancelCompletion(completion)
        case .awaitDeadline:
            endingCompletions.append(completion)
        case .playInAppHaptic:
            completion.task?.cancel()
            deliverTimerCompletionHaptic(completion)
        case .keepSystemNotification:
            // The pending notification stays; keep it matchable in willPresent.
            completion.task?.cancel()
            endingCompletions.append(completion)
        case .doNothing:
            completion.task?.cancel()
        }
    }

    private func cancelCompletion(_ completion: TimerCompletion) {
        completion.task?.cancel()
        guard let notificationID = completion.notificationID else { return }
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [notificationID])
        if UserDefaults.standard.string(forKey: timerNotificationKey) == notificationID {
            UserDefaults.standard.removeObject(forKey: timerNotificationKey)
        }
    }

    private func liveCompletion(where matches: (TimerCompletion) -> Bool) -> TimerCompletion? {
        ([activityCompletion, restCompletion].compactMap { $0 } + endingCompletions).first(where: matches)
    }

    private func isFinished(id: String, timerKey: String, deadline: TimeInterval) -> Bool {
        finishedCompletions.contains {
            $0.id == id || ($0.timerKey == timerKey
                && abs($0.deadline - deadline) <= TimerCompletionPolicy.clockTolerance)
        }
    }

    private func isFinished(_ completion: TimerCompletion) -> Bool {
        isFinished(id: completion.id, timerKey: completion.timerKey, deadline: completion.deadline)
    }

    private func markFinished(_ completion: TimerCompletion) {
        finishedCompletions = Array((finishedCompletions
            + [(completion.id, completion.timerKey, completion.deadline)]).suffix(16))
    }

    private func completionDeadlineReached(id: String) {
        guard let completion = liveCompletion(where: { $0.id == id }) else { return }
        let decision = TimerCompletionPolicy.decision(deadline: completion.deadline,
            now: Date().timeIntervalSince1970, appState: timerCompletionAppState,
            workoutSessionIsRunningOrPaused: workoutSessionIsRunningOrPaused,
            alreadyDelivered: isFinished(completion))
        if decision == .playInAppHaptic {
            deliverTimerCompletionHaptic(completion)
        }
    }

    private func scheduleCompletionNotification(_ completion: TimerCompletion, body: String) {
        guard let notificationID = completion.notificationID else { return }
        UserDefaults.standard.set(notificationID, forKey: timerNotificationKey)
        // A workout session keeps the in-app haptic reliable; a slightly later
        // trigger lets that haptic remove the notification before it can also buzz.
        let delay: TimeInterval = workoutSessionIsRunningOrPaused ? 1 : 0
        let center = UNUserNotificationCenter.current()
        Task { [weak self] in
            let authorized = (try? await center.requestAuthorization(options: [.alert, .sound])) ?? false
            guard authorized, let self,
                  self.liveCompletion(where: { $0.notificationID == notificationID }) != nil else { return }
            let remaining = completion.deadline - Date().timeIntervalSince1970
            guard remaining > 0 else { return }
            let content = UNMutableNotificationContent()
            content.title = "Timer complete"
            content.body = body
            content.sound = .default
            content.userInfo = [Self.timerNotificationRevisionKey: completion.id]
            let request = UNNotificationRequest(identifier: notificationID, content: content,
                trigger: UNTimeIntervalNotificationTrigger(timeInterval: remaining + delay, repeats: false))
            try? await center.add(request)
            // An old authorization/add continuation must not re-install a timer
            // cancelled by a pause or a newer snapshot. Each schedule has its own ID.
            if self.liveCompletion(where: { $0.notificationID == notificationID }) == nil
                || self.isFinished(completion) {
                center.removePendingNotificationRequests(withIdentifiers: [notificationID])
                center.removeDeliveredNotifications(withIdentifiers: [notificationID])
            }
        }
    }

    private var timerCompletionAppState: TimerCompletionPolicy.AppState {
        switch WKExtension.shared().applicationState {
        case .active: return .active
        case .inactive: return .inactive
        case .background: return .background
        @unknown default: return .background
        }
    }

    private var workoutSessionIsRunningOrPaused: Bool {
        session?.state == .running || session?.state == .paused
    }

    private func deliverTimerCompletionHaptic(_ completion: TimerCompletion) {
        guard !isFinished(completion) else { return }
        markFinished(completion)
        completion.task?.cancel()
        guard let notificationID = completion.notificationID else {
            WKInterfaceDevice.current().play(.notification)
            return
        }
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: [notificationID])
        if UserDefaults.standard.string(forKey: timerNotificationKey) == notificationID {
            UserDefaults.standard.removeObject(forKey: timerNotificationKey)
        }
        // If the system notification already fired (for example while the app
        // was suspended), it already buzzed; do not buzz a second time.
        Task {
            let delivered = await center.deliveredNotifications().map(\.request.identifier)
            guard !delivered.contains(notificationID) else { return }
            WKInterfaceDevice.current().play(.notification)
        }
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        let identifier = notification.request.identifier
        let revision = notification.request.content.userInfo[Self.timerNotificationRevisionKey] as? String
        Task { @MainActor [weak self] in
            guard let self,
                  let revision,
                  let completion = self.liveCompletion(where: { $0.notificationID == identifier }),
                  completion.id == revision,
                  !self.isFinished(completion) else {
                completionHandler([])
                return
            }
            self.markFinished(completion)
            completion.task?.cancel()
            completionHandler([.sound, .banner, .list])
        }
    }

    override init() {
        super.init()
        UNUserNotificationCenter.current().delegate = self
        if let data = UserDefaults.standard.data(forKey: timerStateKey) {
            if let replica = try? JSONDecoder().decode(ActivityTimerReplica.self, from: data) {
                activityTimer = replica.timer
                timerActions = replica.actions
                lastTimerSnapshotAt = replica.lastSnapshotAt
            } else {
                // Migration from the first timer cache format.
                activityTimer = try? JSONDecoder().decode(ActivityTimerState.self, from: data)
                if let data = UserDefaults.standard.data(forKey: timerActionsKey) {
                    timerActions = (try? JSONDecoder().decode([ActivityTimerAction].self, from: data)) ?? []
                }
            }
        }
        timerSyncPending = !timerActions.isEmpty
        // A running timer restored from disk is rescheduled under a new ID.
        if let previousID = UserDefaults.standard.string(forKey: timerNotificationKey) {
            UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [previousID])
            UserDefaults.standard.removeObject(forKey: timerNotificationKey)
        }
        scheduleTimerCompletion()
        if WCSession.isSupported() {
            WCSession.default.delegate = self
            WCSession.default.activate()
        }
    }

    nonisolated func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {
        self.session(session, didReceiveApplicationContext: session.receivedApplicationContext)
        Task { @MainActor in publishState(); publishTimerActions(transfer: false) }
    }

    nonisolated func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
        if let command = message["workoutControl"] as? String {
            Task { @MainActor in
                switch command {
                case "pause" where pausedAt == nil && startedAt != nil: togglePause()
                case "resume" where pausedAt != nil: togglePause()
                case "end": await finish()
                default: break
                }
            }
        } else {
            self.session(session, didReceiveApplicationContext: message)
        }
    }

    nonisolated func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
        Task { @MainActor in
            if let requestedAt = applicationContext["sessionEnd"] as? Double { receiveSessionEnd(requestedAt) }
            if let json = applicationContext["activityTimer"] as? String { receiveActivityTimer(json) }
            if let json = applicationContext["rhythmSet"] as? String,
               let set = try? JSONDecoder().decode(CurrentSet.self, from: Data(json.utf8)) {
                currentSet = set
            }
        }
    }

    private func receiveSessionEnd(_ requestedAt: Double) {
        guard requestedAt.isFinite else { return }
        pendingSessionEnd = max(pendingSessionEnd ?? requestedAt, requestedAt)
        applySessionEnd()
    }

    private func applySessionEnd() {
        guard let requestedAt = pendingSessionEnd else { return }
        switch SessionEndPolicy.decision(requestedAt: requestedAt,
            workoutRequestedAt: workoutRequestedAt, busy: busy) {
        case .wait: return
        case .discard: pendingSessionEnd = nil
        case .finish:
            pendingSessionEnd = nil
            Task { await finish() }
        }
    }

    nonisolated func sessionReachabilityDidChange(_ session: WCSession) {
        Task { @MainActor in publishState(); publishTimerActions(transfer: false) }
    }

    private func publishState() {
        guard WCSession.isSupported(), WCSession.default.activationState == .activated else { return }
        let state = startedAt == nil ? "idle" : pausedAt == nil ? "running" : "paused"
        let update = ["workoutState": state]
        var context = WCSession.default.applicationContext
        context["workoutState"] = state
        try? WCSession.default.updateApplicationContext(context)
        if WCSession.default.isReachable {
            WCSession.default.sendMessage(update, replyHandler: nil)
        }
    }

    func sendSetAction(_ action: String, key: String) async {
        guard let session, !completing else { return }
        completing = true
        if action == "endRest", let rest = restCompletion,
           rest.deadline > Date().timeIntervalSince1970 {
            // Ending rest early never buzzes, even if the phone reports it late.
            restCompletion = nil
            cancelCompletion(rest)
            markFinished(rest)
        }
        do {
            if WCSession.isSupported(), WCSession.default.isReachable {
                WCSession.default.sendMessage(["setAction": "\(action):\(key)"], replyHandler: nil) { _ in
                    Task { try? await session.sendToRemoteWorkoutSession(data: Data("\(action):\(key)".utf8)) }
                }
            } else {
                try await session.sendToRemoteWorkoutSession(data: Data("\(action):\(key)".utf8))
            }
            try await Task.sleep(for: .seconds(3))
        } catch {
            self.error = error.localizedDescription
        }
        completing = false
    }
    private let store = HKHealthStore()
    private let location = CLLocationManager()
    private var routeBuilder: HKWorkoutRouteBuilder?
    private var routeWrites: Task<Int, Never>?
    private var routeStartedAt: Date?
    private var watchIsActive = false
    private var session: HKWorkoutSession?
    private var builder: HKLiveWorkoutBuilder?
    private var workoutRequestedAt: Double?
    private var pendingSessionEnd: Double?

    func handle(_ configuration: HKWorkoutConfiguration) {
        Task { await start(configuration) }
    }

    func start(_ configuration: HKWorkoutConfiguration = HKWorkoutConfiguration()) async {
        guard startedAt == nil, !busy else { return }
        busy = true
        defer { busy = false }
        workoutRequestedAt = Date().timeIntervalSince1970 * 1000
        error = nil
        saved = false
        if configuration.activityType == .other {
            configuration.activityType = .traditionalStrengthTraining
            configuration.locationType = .indoor
        }
        isStrength = configuration.activityType == .traditionalStrengthTraining
        switch configuration.activityType {
        case .walking: title = configuration.locationType == .indoor ? "Indoor walk" : "Outdoor walk"
        case .running: title = configuration.locationType == .indoor ? "Indoor run" : "Outdoor run"
        case .cycling: title = configuration.locationType == .indoor ? "Indoor cycle" : "Outdoor cycle"
        default: title = "Strength training"
        }
        do {
            let outdoor = configuration.locationType == .outdoor
            var share: Set<HKSampleType> = [.workoutType()]
            if outdoor { share.insert(HKSeriesType.workoutRoute()) }
            let distanceType: HKQuantityType?
            switch configuration.activityType {
            case .walking, .running: distanceType = HKQuantityType(.distanceWalkingRunning)
            case .cycling: distanceType = HKQuantityType(.distanceCycling)
            default: distanceType = nil
            }
            var read: Set<HKObjectType> = [HKQuantityType(.heartRate), HKQuantityType(.activeEnergyBurned)]
            if let distanceType { read.insert(distanceType) }
            if outdoor { read.insert(HKSeriesType.workoutRoute()) }
            try await store.requestAuthorization(toShare: share, read: read)
            let session = try HKWorkoutSession(healthStore: store, configuration: configuration)
            session.delegate = self
            let builder = session.associatedWorkoutBuilder()
            builder.dataSource = HKLiveWorkoutDataSource(healthStore: store, workoutConfiguration: configuration)
            let date = Date()
            session.startActivity(with: date)
            do {
                try await builder.beginCollection(at: date)
            } catch {
                session.end()
                throw error
            }
            self.session = session
            self.builder = builder
            startedAt = date
            publishState()
            if outdoor {
                routeBuilder = builder.seriesBuilder(for: HKSeriesType.workoutRoute()) as? HKWorkoutRouteBuilder
                routeStartedAt = date
                location.delegate = self
                location.desiredAccuracy = kCLLocationAccuracyBest
                updateRouteLocation(isActive: watchIsActive)
            }
            Task {
                do { try await session.startMirroringToCompanionDevice() }
                catch { NSLog("Rhythm workout mirroring failed: %@", error.localizedDescription) }
            }
        } catch {
            workoutRequestedAt = nil
            self.error = error.localizedDescription
        }
    }

    func togglePause() {
        if let pausedAt {
            startedAt = startedAt?.addingTimeInterval(Date().timeIntervalSince(pausedAt))
            self.pausedAt = nil
            session?.resume()
        } else {
            pausedAt = Date()
            session?.pause()
        }
        publishState()
    }

    func finish() async {
        guard let session, let builder, !busy else { return }
        busy = true
        defer { busy = false }
        let recordedOutdoorWorkout = routeStartedAt != nil
        routeStartedAt = nil
        location.stopUpdatingLocation()
        let pointCount = await routeWrites?.value ?? 0
        session.end()
        do {
            try await builder.endCollection(at: Date())
            if let workout = try await builder.finishWorkout() {
                saved = true
                if let routeBuilder, pointCount > 0 {
                    do {
                        _ = try await routeBuilder.finishRoute(with: workout, metadata: nil)
                    } catch {
                        NSLog("Rhythm failed to save workout route: %@", error.localizedDescription)
                    }
                } else if recordedOutdoorWorkout {
                    NSLog("Rhythm outdoor workout saved without route locations")
                }
            }
        } catch {
            self.error = error.localizedDescription
        }
        routeWrites = nil
        routeBuilder = nil
        currentSet = nil
        self.session = nil
        self.builder = nil
        workoutRequestedAt = nil
        startedAt = nil
        pausedAt = nil
        publishState()
    }

    func updateRouteLocation(isActive: Bool) {
        watchIsActive = isActive
        guard routeBuilder != nil, routeStartedAt != nil else { return }
        switch location.authorizationStatus {
        case .notDetermined:
            if isActive { location.requestWhenInUseAuthorization() }
        case .authorizedAlways, .authorizedWhenInUse:
            location.startUpdatingLocation()
        default:
            location.stopUpdatingLocation()
        }
    }

    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        Task { @MainActor in updateRouteLocation(isActive: watchIsActive) }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        if (error as? CLError)?.code != .locationUnknown {
            NSLog("Rhythm workout location updates failed: %@", error.localizedDescription)
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        Task { @MainActor in
            guard let routeBuilder, let routeStartedAt, pausedAt == nil, !busy else { return }
            let points = locations.filter {
                $0.timestamp >= routeStartedAt && $0.horizontalAccuracy >= 0 && $0.horizontalAccuracy <= 50
            }
            guard !points.isEmpty else { return }

            let previousWrite = routeWrites
            routeWrites = Task {
                let count = await previousWrite?.value ?? 0
                do {
                    try await routeBuilder.insertRouteData(points)
                    return count + points.count
                } catch {
                    NSLog("Rhythm failed to add workout route locations: %@", error.localizedDescription)
                    return count
                }
            }
        }
    }

    nonisolated func workoutSession(
        _ workoutSession: HKWorkoutSession, didReceiveDataFromRemoteWorkoutSession data: [Data]
    ) {
        Task { @MainActor in
            guard session === workoutSession else { return }
            for message in data {
                if let snapshot = try? JSONDecoder().decode(CurrentSet.self, from: message) {
                    currentSet = snapshot
                    continue
                }
                let command = String(data: message, encoding: .utf8)
                if let command, command.hasPrefix("switch:"), !busy {
                    let parts = command.split(separator: ":")
                    if parts.count == 3, let activity = UInt(parts[1]), let location = Int(parts[2]),
                       let workoutType = HKWorkoutActivityType(rawValue: activity),
                       let locationType = HKWorkoutSessionLocationType(rawValue: location) {
                        let configuration = HKWorkoutConfiguration()
                        configuration.activityType = workoutType
                        configuration.locationType = locationType
                        await finish()
                        if saved { await start(configuration) }
                    }
                    continue
                }
                if let command, command.hasPrefix("sessionEnd:") {
                    if let requestedAt = Double(command.dropFirst("sessionEnd:".count)) {
                        receiveSessionEnd(requestedAt)
                    }
                    continue
                }
                switch command {
                case "pause" where pausedAt == nil: togglePause()
                case "resume" where pausedAt != nil: togglePause()
                case "end": await finish()
                default: break
                }
            }
        }
    }

    nonisolated func workoutSession(
        _ workoutSession: HKWorkoutSession, didChangeTo toState: HKWorkoutSessionState,
        from fromState: HKWorkoutSessionState, date: Date
    ) {}

    nonisolated func workoutSession(_ workoutSession: HKWorkoutSession, didFailWithError error: Error) {
        Task { @MainActor in
            guard session === workoutSession, !busy else { return }
            self.error = error.localizedDescription
            location.stopUpdatingLocation()
            routeBuilder = nil
            routeWrites = nil
            routeStartedAt = nil
            session = nil
            builder = nil
            workoutRequestedAt = nil
            startedAt = nil
            pausedAt = nil
            publishState()
        }
    }

    var heartRate: Int? {
        builder?.statistics(for: HKQuantityType(.heartRate))?
            .mostRecentQuantity().map { Int($0.doubleValue(for: HKUnit.count().unitDivided(by: .minute()))) }
    }
}

struct WorkoutView: View {
    @ObservedObject var workout: WorkoutController
    @State private var confirmEnd = false

    var body: some View {
        Group {
            if let start = workout.startedAt {
                TabView {
                    if workout.activityTimer != nil { ScrollView { activityTimerPage } }
                    if workout.isStrength {
                        ScrollView { currentSetPage }
                    }
                    ScrollView { metricsPage(start: start) }
                    ScrollView {
                        VStack(spacing: 8) {
                            Text("Workout controls").font(.headline)
                            Button(workout.pausedAt == nil ? "Pause workout" : "Resume workout") {
                                workout.togglePause()
                            }
                            Button("End workout", role: .destructive) { confirmEnd = true }
                        }
                        .padding(.horizontal, 4)
                    }
                }
                .tabViewStyle(.page)
            } else if workout.activityTimer != nil {
                ScrollView { activityTimerPage }
            } else if workout.saved {
                ScrollView {
                    VStack(spacing: 8) {
                        Image(systemName: "checkmark.circle.fill")
                            .font(.title2)
                            .foregroundStyle(Color(red: 125.0 / 255, green: 191.0 / 255, blue: 148.0 / 255))
                            .accessibilityHidden(true)
                        Text("Session complete").font(.headline)
                        Text("Workout saved to Apple Health.")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                        if let error = workout.error {
                            Text(error).font(.footnote).foregroundStyle(.secondary)
                        }
                        Button("OK") {
                            workout.saved = false
                            workout.error = nil
                        }
                    }
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 4)
                }
            } else {
                ScrollView {
                    VStack(spacing: 8) {
                        if let url = Bundle.main.url(forResource: "RhythmMark", withExtension: "png"),
                           let logo = UIImage(contentsOfFile: url.path) {
                            Image(uiImage: logo).resizable().scaledToFit().frame(width: 48, height: 48)
                                .accessibilityHidden(true)
                        }
                        Text("Rhythm Fitness").font(.headline)
                        Text("Start a session on your iPhone with Apple Watch recording enabled in Settings.")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                            .multilineTextAlignment(.center)
                        if let error = workout.error {
                            Text(error).font(.footnote).foregroundStyle(.secondary)
                        }
                    }
                    .padding(.horizontal, 4)
                }
            }
        }
        .disabled(workout.busy)
        .confirmationDialog("End workout?", isPresented: $confirmEnd) {
            Button("End workout", role: .destructive) { Task { await workout.finish() } }
        }
    }

    private var activityTimerPage: some View {
        VStack(spacing: 8) {
            if let timer = workout.activityTimer {
                Text(timer.title).font(.headline).multilineTextAlignment(.center)
                Text("Activity timer").font(.caption).foregroundStyle(.secondary)
                TimelineView(.periodic(from: .now, by: 0.25)) { context in
                    digits(Int(max(0, timer.duration - timer.elapsedSeconds(at: context.date))))
                }
                if timer.completed == true {
                    Text("Set complete").font(.headline)
                } else {
                    if timer.elapsedSeconds() >= timer.duration {
                        Text("Timer complete").font(.caption)
                    } else if timer.isRunning {
                        Button("Pause timer") { workout.controlActivityTimer("pause") }
                    } else {
                        Button(timer.elapsed > 0 ? "Resume timer" : "Start timer") {
                            workout.controlActivityTimer(timer.elapsed > 0 ? "resume" : "start")
                        }
                    }
                    Button("Stop & save") { workout.controlActivityTimer("stop") }
                        .disabled(!timer.isRunning && timer.elapsed == 0)
                }
                if workout.timerSyncPending {
                    Text("Saved on Watch · waiting to sync").font(.caption).foregroundStyle(.secondary)
                        .multilineTextAlignment(.center)
                }
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.horizontal, 4)
    }

    private var currentSetPage: some View {
        VStack(spacing: 8) {
            if let set = workout.currentSet, let key = set.key {
                if set.timerLabel == "Rest timer" {
                    TimelineView(.periodic(from: .now, by: 0.25)) { context in
                        let remaining = remainingSeconds(set, at: context.date)
                        if remaining > 0 {
                            VStack(spacing: 6) {
                                Text("Rest").font(.headline)
                                digits(remaining)
                                Button("End rest") {
                                    Task { await workout.sendSetAction("endRest", key: key) }
                                }
                                .disabled(workout.completing)
                                VStack(spacing: 2) {
                                    Text("Next")
                                    Text(set.title ?? "Next exercise")
                                    if let label = set.setLabel {
                                        Text(label)
                                    }
                                    if let detail = set.detail, !detail.isEmpty {
                                        Text(detail)
                                    }
                                }
                                .font(.caption)
                                .foregroundStyle(.secondary)
                                .multilineTextAlignment(.center)
                            }
                        } else {
                            setDetails(set, key: key)
                        }
                    }
                } else {
                    setDetails(set, key: key)
                }
            } else {
                Text(workout.title).font(.headline)
                Text("Open your session on iPhone to see the current set.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
            }
            if let error = workout.error {
                Text(error).font(.footnote).foregroundStyle(.secondary)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.horizontal, 4)
    }

    private func setDetails(_ set: CurrentSet, key: String) -> some View {
        VStack(spacing: 8) {
            if let label = set.setLabel {
                Text(label).font(.caption).foregroundStyle(.secondary)
            }
            Text(set.title ?? "Current exercise").font(.headline)
                .multilineTextAlignment(.center)
            if let detail = set.detail, !detail.isEmpty {
                Text(detail).multilineTextAlignment(.center)
            }
            Button("Mark Complete") {
                Task { await workout.sendSetAction("complete", key: key) }
            }
            .disabled(workout.completing)
        }
    }

    private func metricsPage(start: Date) -> some View {
        TimelineView(.periodic(from: start, by: 0.25)) { context in
            let elapsed = max(0, Int((workout.pausedAt ?? context.date).timeIntervalSince(start)))
            VStack(spacing: 6) {
                Text(workout.title).font(.headline)
                Text("Workout elapsed").font(.caption).foregroundStyle(.secondary)
                digits(elapsed)
                if let bpm = workout.heartRate {
                    Label("\(bpm) BPM", systemImage: "heart.fill")
                        .foregroundStyle(.secondary)
                }

            }
            .frame(maxWidth: .infinity)
            .padding(.horizontal, 4)
        }
    }

    private func remainingSeconds(_ set: CurrentSet, at date: Date) -> Int {
        set.deadline.map {
            Int(max(0, ceil($0 / 1000 - date.timeIntervalSince1970)))
        } ?? set.remaining ?? 0
    }

    private func digits(_ seconds: Int) -> some View {
        Text(formatted(seconds))
            .font(.system(size: 42, weight: .bold, design: .monospaced))
            .minimumScaleFactor(0.55)
            .lineLimit(1)
    }

    private func formatted(_ seconds: Int) -> String {
        String(format: "%02d:%02d", seconds / 60, seconds % 60)
    }
}
