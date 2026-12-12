import { SymbolView } from 'expo-symbols';
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSectionBack } from './EdgeBack';
import { ApiError } from './api';
import { loadEmployees, type Employee, type EmployeeDirectory } from './employees';
import { colors, layout } from './theme';
import type { AuthorizedRequest } from './workspace';

const statusLabels: Readonly<Record<string, string>> = {
  active: 'Активен', invited: 'Приглашён', suspended: 'Приостановлен', archived: 'В архиве',
};

function EmployeeSummary({ employee, department }: { employee: Employee; department?: string }) {
  const initials = employee.name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();
  return <>
    <Text style={styles.avatar} accessible={false}>{initials || '•'}</Text>
    <View style={styles.employeeText}>
      <Text style={styles.name}>{employee.name}</Text>
      {!!employee.jobTitle && <Text style={styles.secondary}>{employee.jobTitle}</Text>}
      {!!department && <Text style={styles.secondary}>{department}</Text>}
    </View>
  </>;
}

export default function EmployeesScreen({ request, disabled }: { request: AuthorizedRequest; disabled: boolean }) {
  const insets = useSafeAreaInsets();
  const isLoading = useRef(false);
  const started = useRef(false);
  const [directory, setDirectory] = useState<EmployeeDirectory | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [activeOnly, setActiveOnly] = useState(true);
  const [selected, setSelected] = useState('');
  const departments = useMemo(() => new Map(directory?.departments.map(item => [item.id, item.name])), [directory]);
  const visible = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return directory?.employees.filter(employee => (!activeOnly || employee.status === 'active') &&
      [employee.name, employee.username, employee.jobTitle, departments.get(employee.departmentId ?? '')]
        .some(text => text?.toLocaleLowerCase().includes(query)))
      .sort((left, right) => left.name.localeCompare(right.name, 'ru')) ?? [];
  }, [activeOnly, departments, directory, search]);
  const employee = directory?.employees.find(item => item.id === selected);
  const manager = employee && directory?.employees.find(item => item.id === employee.directManagerUserId);

  async function refresh() {
    if (disabled || isLoading.current) return;
    isLoading.current = true;
    setRefreshing(true);
    setError('');
    try {
      setDirectory(await request(loadEmployees));
    } catch (failure) {
      const forbidden = failure instanceof ApiError && failure.status === 403;
      if (forbidden) setDirectory(null);
      setError(forbidden ? 'Справочник недоступен для вашей учётной записи.' : 'Не удалось загрузить сотрудников.');
    } finally {
      isLoading.current = false;
      setRefreshing(false);
    }
  }

  const loadOnce = useEffectEvent(() => {
    if (disabled || started.current) return;
    started.current = true;
    void refresh();
  });
  useEffect(() => { loadOnce(); }, [disabled]);

  const close = () => setSelected('');
  useSectionBack(Boolean(employee), close);

  const contentStyle = [styles.content, { paddingBottom: insets.bottom + 20 }];
  if (employee) return <ScrollView contentContainerStyle={contentStyle}>
    <Pressable accessibilityRole="button" accessibilityLabel="К сотрудникам" onPress={close} style={styles.inlineButton}>
      <SymbolView name="chevron.left" size={14} tintColor={colors.link} />
      <Text style={styles.link}>К сотрудникам</Text>
    </Pressable>
    <View style={styles.card}>
      <View style={styles.employeeRow}>
        <EmployeeSummary employee={employee} department={departments.get(employee.departmentId ?? '')} />
      </View>
      <Text style={styles.secondary}>Учётная запись</Text>
      <Text style={styles.value}>{employee.username}</Text>
      <Text style={styles.secondary}>Статус</Text>
      <Text style={styles.value}>{statusLabels[employee.status] ?? 'Не указан'}</Text>
      {manager && <>
        <Text style={styles.secondary}>Руководитель</Text>
        <Text style={styles.value}>{manager.name}</Text>
      </>}
    </View>
  </ScrollView>;

  return <FlatList data={visible} keyExtractor={item => item.id} contentContainerStyle={contentStyle}
    keyboardShouldPersistTaps="handled" refreshing={refreshing} onRefresh={() => void refresh()}
    ListHeaderComponent={<View style={styles.header}>
      <Text accessibilityRole="header" style={styles.heading}>Сотрудники</Text>
      <View style={styles.search}>
        <SymbolView name="magnifyingglass" size={17} tintColor={colors.link} />
        <TextInput accessibilityLabel="Поиск сотрудников" placeholder="Имя, должность или подразделение"
          placeholderTextColor={colors.muted} value={search} onChangeText={setSearch} style={styles.input} />
      </View>
      <View style={styles.filters}>
        {[true, false].map(active => <Pressable key={String(active)} accessibilityRole="button"
          accessibilityState={{ selected: active === activeOnly }} onPress={() => setActiveOnly(active)}
          style={[styles.filter, active === activeOnly && styles.selected]}>
          <Text style={styles.link}>{active ? 'Активные' : 'Все сотрудники'}</Text>
        </Pressable>)}
      </View>
      {!!error && <View style={styles.card}>
        <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
        <Pressable accessibilityRole="button" disabled={disabled} onPress={() => void refresh()} style={styles.inlineButton}>
          <Text style={styles.link}>Повторить загрузку</Text>
        </Pressable>
      </View>}
    </View>}
    renderItem={({ item }) => <Pressable accessibilityRole="button" onPress={() => setSelected(item.id)}
      style={({ pressed }) => [styles.card, styles.employeeRow, pressed && styles.selected]}>
      <EmployeeSummary employee={item} department={departments.get(item.departmentId ?? '')} />
      <SymbolView name="chevron.right" size={14} tintColor={colors.link} accessible={false} />
    </Pressable>}
    ListEmptyComponent={refreshing && !directory ? <ActivityIndicator color={colors.link} accessibilityLabel="Загрузка сотрудников" />
      : directory && !error ? <Text style={styles.secondary}>Сотрудники не найдены.</Text> : undefined} />;
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: layout.inset, paddingTop: 12, gap: layout.rowGap },
  header: { gap: 8, marginBottom: 8 },
  heading: { color: colors.ink, fontSize: 28, fontWeight: '600', marginBottom: 8 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: layout.control, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line, backgroundColor: colors.surface, paddingHorizontal: 12 },
  input: { flex: 1, minHeight: 46, color: colors.ink, fontSize: 16 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  filter: { minHeight: 44, justifyContent: 'center', backgroundColor: colors.surface, borderRadius: layout.control, paddingHorizontal: 12 },
  selected: { backgroundColor: colors.selected },
  card: { backgroundColor: colors.surface, borderRadius: layout.card, padding: layout.inset, gap: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  employeeRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  employeeText: { flex: 1, gap: 3 },
  avatar: { width: 42, height: 42, lineHeight: 42, borderRadius: 21, overflow: 'hidden',
    color: colors.link, backgroundColor: colors.selected, textAlign: 'center', fontWeight: '700' },
  name: { color: colors.ink, fontSize: 16, fontWeight: '700' },
  value: { color: colors.ink, fontSize: 15 },
  secondary: { color: colors.muted, fontSize: 13 },
  link: { color: colors.link, fontSize: 14, fontWeight: '600' },
  inlineButton: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', minHeight: 44, gap: 6 },
  error: { color: colors.error, fontSize: 14 },
});
