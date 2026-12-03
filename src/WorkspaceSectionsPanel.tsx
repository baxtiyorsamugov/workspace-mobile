import { StyleSheet, Text, View } from 'react-native';
import { colors } from './theme';
import WorkspaceSectionCards from './WorkspaceSectionCards';
import { workspaceSectionGroups, type WorkspaceSection } from './workspaceSections';

export default function WorkspaceSectionsPanel({ sections, disabled, onOpen }: {
  sections: readonly WorkspaceSection[]; disabled: boolean; onOpen: (section: WorkspaceSection) => void;
}) {
  const allowed = new Set(sections.map(section => section.key));
  return <View style={styles.panel}>
    {workspaceSectionGroups.map(group => {
      const items = group.sections.filter(section => allowed.has(section.key));
      if (!items.length) return null;
      return <View key={group.title} style={styles.group}>
        <Text accessibilityRole="header" style={styles.heading}>{group.title}</Text>
        <WorkspaceSectionCards sections={items} disabled={disabled} onOpen={onOpen} />
      </View>;
    })}
  </View>;
}

const styles = StyleSheet.create({
  panel: { gap: 16 },
  group: { gap: 6 },
  heading: { marginHorizontal: 5, color: colors.muted, fontSize: 14, fontWeight: '600' },
});
