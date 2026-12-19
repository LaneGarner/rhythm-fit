import AppHeader from '../components/AppHeader';
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import {
  Alert,
  Keyboard,
  Modal,
  ScrollView,
  FlatList,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import FloatingAddButton from '../components/FloatingAddButton';
import HeaderButton from '../components/HeaderButton';
import InlineError from '../components/InlineError';
import { useAuth } from '../context/AuthContext';
import {
  addToLibrary,
  getCachedLibrary,
  LibraryItem,
  removeFromLibrary,
  updateLibraryItem,
} from '../services/libraryService';
import { getActivityTypes } from '../services/activityTypeService';
import { useTheme } from '../theme/ThemeContext';
import { useResponsiveLayout } from '../hooks/useResponsiveLayout';
import { toTitleCase } from '../utils/storage';

export default function ActivityLibraryScreen({ navigation }: any) {
  const { colorScheme, colors } = useTheme();
  const isDark = colorScheme === 'dark';
  const { getAccessToken } = useAuth();
  const { insets } = useResponsiveLayout();

  const [libraryItems, setLibraryItems] = useState<LibraryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingItem, setEditingItem] = useState<LibraryItem | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [editName, setEditName] = useState('');
  const [editType, setEditType] = useState('');
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const activityTypes = getActivityTypes();

  useEffect(() => {
    loadLibrary();
  }, []);

  const loadLibrary = async () => {
    setLoading(true);
    const items = await getCachedLibrary();
    setLibraryItems(items);
    setLoading(false);
  };

  const handleDelete = async (item: LibraryItem) => {
    Alert.alert(
      'Delete Activity',
      `Are you sure you want to delete "${item.name}" from your library?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            const token = await getAccessToken();
            await removeFromLibrary(token, item.id!);
            await loadLibrary();
          },
        },
      ]
    );
  };

  const handleEdit = (item: LibraryItem) => {
    setOpenMenuId(null);
    setIsCreating(false);
    setEditingItem(item);
    setEditName(item.name);
    setEditType(item.type);
    setNameError(null);
    setSaveError(null);
  };

  const handleDeleteWithMenu = (item: LibraryItem) => {
    setOpenMenuId(null);
    handleDelete(item);
  };

  const handleCreateNew = () => {
    setIsCreating(true);
    setEditingItem(null);
    setEditName('');
    setEditType('weight-training');
    setNameError(null);
    setSaveError(null);
  };

  const closeModal = () => {
    setEditingItem(null);
    setIsCreating(false);
    setNameError(null);
    setSaveError(null);
  };

  /** Saves the modal, keeping it open with an inline error on failure. */
  const handleSave = async () => {
    if (saving) return;
    const name = editName.trim();
    if (!name) {
      setNameError('Enter an activity name.');
      return;
    }
    if (!isCreating && !editingItem) return;

    setSaving(true);
    setSaveError(null);
    const fallbackError = isCreating
      ? "Couldn't create the activity. Try again."
      : "Couldn't update the activity. Try again.";
    try {
      const token = await getAccessToken();
      const item = { name: toTitleCase(name), type: editType };
      const result = isCreating
        ? await addToLibrary(token, item)
        : await updateLibraryItem(token, editingItem!.id!, item);
      if (!result.success) {
        setSaveError(result.error || fallbackError);
        return;
      }
    } catch {
      setSaveError(fallbackError);
      return;
    } finally {
      setSaving(false);
    }
    closeModal();
    await loadLibrary();
  };

  const getTypeLabel = (type: string) => {
    const activityType = activityTypes.find(at => at.value === type);
    return activityType?.label || type;
  };

  return (
    <View className="flex-1" style={{ backgroundColor: colors.background }}>
      {/* Header */}
      <AppHeader
        leftAction={
          <HeaderButton label="Back" onPress={() => navigation.goBack()} />
        }
      >
        <View
          style={{ alignItems: 'center', justifyContent: 'center' }}
        >
          <Text
            style={{
              fontSize: 17,
              fontWeight: '600',
              color: colors.text,
              textAlign: 'center',
            }}
          >
            Activity Library
          </Text>
        </View>
      </AppHeader>

      {/* Content */}
      <FlatList
        className="flex-1"
        contentContainerStyle={{ padding: 16, paddingBottom: 140 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        onScrollBeginDrag={() => openMenuId && setOpenMenuId(null)}
        data={loading ? [] : libraryItems}
        keyExtractor={item => item.id!}
        initialNumToRender={12}
        windowSize={7}
        extraData={openMenuId}
        ListHeaderComponent={
          loading ? (
            <Text
              className={`text-center py-8 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}
            >
              Loading...
            </Text>
          ) : libraryItems.length === 0 ? (
            <View className="items-center py-12">
              <Ionicons
                name="library-outline"
                size={48}
                color={colors.textSecondary}
              />
              <Text
                className={`text-lg font-semibold mt-4 ${isDark ? 'text-gray-300' : 'text-gray-700'}`}
              >
                No custom activities yet
              </Text>
              <Text
                className={`text-center mt-2 px-8 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}
              >
                Tap the + button to create a custom activity, or add activities
                from the activity form.
              </Text>
            </View>
          ) : (
            <>
              <Text
                className={`text-sm mb-4 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}
              >
                {libraryItems.length} custom{' '}
                {libraryItems.length === 1 ? 'activity' : 'activities'}
              </Text>
            </>
          )
        }
        renderItem={({ item }) => (
          <View
            key={item.id}
            className="p-4 rounded-lg mb-3"
            style={{
              backgroundColor: colors.cardBackground,
              shadowColor: '#000',
              shadowOffset: { width: 0, height: 1 },
              shadowOpacity: 0.1,
              shadowRadius: 2,
              elevation: 2,
            }}
          >
            <View className="flex-row items-center justify-between">
              <View className="flex-row items-center flex-1">
                <View className="flex-1">
                  <Text
                    className={`text-lg font-semibold ${isDark ? 'text-white' : 'text-gray-900'}`}
                  >
                    {item.name}
                  </Text>
                  <Text
                    className={`text-sm ${isDark ? 'text-gray-400' : 'text-gray-500'}`}
                  >
                    {getTypeLabel(item.type)}
                  </Text>
                </View>
              </View>
              <View style={{ position: 'relative' }}>
                <TouchableOpacity
                  onPress={() =>
                    setOpenMenuId(openMenuId === item.id ? null : item.id!)
                  }
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  style={{ padding: 4 }}
                >
                  <Ionicons
                    name="ellipsis-vertical"
                    size={20}
                    color={colors.textSecondary}
                  />
                </TouchableOpacity>
                {openMenuId === item.id && (
                  <View
                    style={{
                      position: 'absolute',
                      top: 30,
                      right: 0,
                      backgroundColor: colors.surface,
                      borderRadius: 8,
                      shadowColor: '#000',
                      shadowOffset: { width: 0, height: 2 },
                      shadowOpacity: 0.25,
                      shadowRadius: 4,
                      elevation: 5,
                      zIndex: 1000,
                      minWidth: 120,
                      borderWidth: isDark ? 0 : 1,
                      borderColor: colors.border,
                    }}
                  >
                    <TouchableOpacity
                      onPress={() => handleEdit(item)}
                      hitSlop={{
                        top: 10,
                        bottom: 10,
                        left: 10,
                        right: 10,
                      }}
                      style={{
                        paddingVertical: 12,
                        paddingHorizontal: 16,
                        borderBottomWidth: 1,
                        borderBottomColor: colors.border,
                      }}
                    >
                      <Text
                        style={{
                          color: colors.primary.foreground,
                          fontSize: 16,
                          fontWeight: '600',
                        }}
                      >
                        Edit
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => handleDeleteWithMenu(item)}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        paddingVertical: 12,
                        paddingHorizontal: 16,
                      }}
                    >
                      <Ionicons
                        name="trash-outline"
                        size={18}
                        color={colors.error.foreground}
                        style={{ marginRight: 10 }}
                      />
                      <Text style={{ color: colors.error.foreground, fontSize: 16 }}>
                        Delete
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            </View>
          </View>
        )}
      />

      <FloatingAddButton
        onPress={handleCreateNew}
        accessibilityLabel="Add Activity"
      />

      {/* Edit/Create Modal */}
      <Modal
        visible={editingItem !== null || isCreating}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={closeModal}
      >
        <View style={{ flex: 1, backgroundColor: colors.modalBackground }}>
          {/* Modal Header */}
          <View
            className={`p-4 border-b ${isDark ? 'border-zinc-700' : 'border-gray-200'}`}
          >
            <View className="flex-row justify-between items-center">
              <TouchableOpacity
                onPress={closeModal}
                accessibilityRole="button"
              >
                <Text
                  className="text-lg" style={{ color: colors.primary.foreground }}
                >
                  Cancel
                </Text>
              </TouchableOpacity>
              <Text
                className={`text-xl font-bold ${isDark ? 'text-white' : 'text-gray-900'}`}
              >
                {isCreating ? 'New Activity' : 'Edit Activity'}
              </Text>
              <TouchableOpacity
                onPress={handleSave}
                disabled={saving}
                accessibilityRole="button"
                accessibilityState={{ disabled: saving, busy: saving }}
              >
                <Text
                  className="text-lg font-semibold" style={{ color: colors.primary.foreground }}
                >
                  Save
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          <ScrollView
            className="flex-1"
            contentContainerStyle={{
              padding: 16,
              paddingBottom: Math.max(32, insets.bottom + 24),
            }}
            keyboardShouldPersistTaps="handled"
            scrollIndicatorInsets={{ bottom: insets.bottom }}
          >
            {/* Name Input */}
            <View className="mb-6">
              <Text
                className={`text-lg font-semibold mb-2 ${isDark ? 'text-white' : 'text-gray-900'}`}
              >
                Activity Name
              </Text>
              <TextInput
                value={editName}
                onChangeText={text => {
                  setEditName(isCreating ? toTitleCase(text) : text);
                  setNameError(null);
                  setSaveError(null);
                }}
                accessibilityLabel="Activity name"
                placeholder="Enter activity name"
                placeholderTextColor={colors.textSecondary}
                className={`px-4 border rounded-lg ${
                  isDark
                    ? 'bg-zinc-800 border-zinc-600 text-white'
                    : 'bg-white border-gray-300 text-gray-900'
                }`}
                style={{
                  height: 48,
                  fontSize: 16,
                  paddingTop: 0,
                  paddingBottom: 0,
                  ...(nameError && { borderColor: colors.error.foreground }),
                }}
                autoCapitalize={isCreating ? 'words' : 'sentences'}
                returnKeyType="done"
                onSubmitEditing={() => Keyboard.dismiss()}
              />
              <InlineError message={nameError} />
              <InlineError message={saveError} />
            </View>

            {/* Type Selection */}
            <View className="mb-6">
              <Text
                className={`text-lg font-semibold mb-2 ${isDark ? 'text-white' : 'text-gray-900'}`}
              >
                Activity Type
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {activityTypes.map(type => {
                  const isSelected = editType === type.value;
                  return (
                    <TouchableOpacity
                      key={type.value}
                      onPress={() => setEditType(type.value)}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 6,
                        paddingHorizontal: 16,
                        paddingVertical: 8,
                        borderRadius: 12,
                        borderWidth: 2,
                        borderColor: isSelected
                          ? colors.primary.main
                          : colors.border,
                        backgroundColor: isSelected
                          ? colors.primary.background
                          : colors.surface,
                      }}
                    >
                      <Text
                        className={`text-base ${isDark ? 'text-white' : 'text-gray-900'}`}
                      >
                        {type.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}
