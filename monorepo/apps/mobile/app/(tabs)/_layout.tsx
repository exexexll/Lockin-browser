import { Tabs } from 'expo-router';
import { View, StyleSheet, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

type IconName = keyof typeof Ionicons.glyphMap;

// Matching desktop browser's color scheme
const THEME = {
  background: '#0a0a0f',
  surface: '#111118',
  border: 'rgba(255,255,255,0.08)',
  primary: '#6366f1',
  primaryLight: '#818cf8',
  text: '#ffffff',
  textMuted: 'rgba(255,255,255,0.4)',
};

const TabIcon = ({ name, focused }: { name: string; focused: boolean }) => {
  const iconMap: Record<string, { focused: IconName; unfocused: IconName }> = {
    browser: { focused: 'globe', unfocused: 'globe-outline' },
    tabs: { focused: 'browsers', unfocused: 'browsers-outline' },
    research: { focused: 'sparkles', unfocused: 'sparkles-outline' },
    sessions: { focused: 'timer', unfocused: 'timer-outline' },
    more: { focused: 'menu', unfocused: 'menu-outline' },
  };

  const icons = iconMap[name] || { focused: 'ellipse', unfocused: 'ellipse-outline' };
  const iconName = focused ? icons.focused : icons.unfocused;

  return (
    <View style={[styles.iconContainer, focused && styles.iconContainerFocused]}>
      <Ionicons 
        name={iconName} 
        size={22} 
        color={focused ? THEME.primary : THEME.textMuted} 
      />
    </View>
  );
};

export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{
        tabBarStyle: {
          backgroundColor: THEME.background,
          borderTopColor: THEME.border,
          borderTopWidth: 1,
          height: Platform.OS === 'ios' ? 88 : 70,
          paddingTop: 8,
          paddingBottom: Platform.OS === 'ios' ? 28 : 12,
          elevation: 0,
        },
        tabBarActiveTintColor: THEME.primary,
        tabBarInactiveTintColor: THEME.textMuted,
        tabBarLabelStyle: {
          fontSize: 10,
          fontWeight: '600',
          marginTop: 2,
        },
        tabBarItemStyle: {
          paddingTop: 4,
        },
        headerStyle: {
          backgroundColor: THEME.background,
          shadowColor: 'transparent',
          borderBottomWidth: 1,
          borderBottomColor: THEME.border,
          elevation: 0,
        },
        headerTintColor: THEME.text,
        headerTitleStyle: {
          fontWeight: '700',
          fontSize: 17,
          letterSpacing: -0.3,
        },
        headerShadowVisible: false,
      }}
    >
      <Tabs.Screen
        name="browser"
        options={{
          title: 'Browse',
          headerShown: false,
          tabBarIcon: ({ focused }) => <TabIcon name="browser" focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="index"
        options={{
          title: 'Tabs',
          headerTitle: 'Tabs',
          tabBarIcon: ({ focused }) => <TabIcon name="tabs" focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="research"
        options={{
          title: 'Research',
          headerTitle: 'QuickBrowse AI',
          headerShown: false,
          tabBarIcon: ({ focused }) => <TabIcon name="research" focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="sessions"
        options={{
          title: 'Focus',
          headerTitle: 'Focus Sessions',
          tabBarIcon: ({ focused }) => <TabIcon name="sessions" focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="more"
        options={{
          title: 'More',
          headerTitle: 'More',
          tabBarIcon: ({ focused }) => <TabIcon name="more" focused={focused} />,
        }}
      />
      {/* Hidden screens */}
      <Tabs.Screen name="profile" options={{ href: null }} />
      <Tabs.Screen name="history" options={{ href: null }} />
      <Tabs.Screen name="albums" options={{ href: null }} />
      <Tabs.Screen name="settings" options={{ href: null }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  iconContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 32,
    height: 32,
    borderRadius: 8,
  },
  iconContainerFocused: {
    backgroundColor: 'rgba(99, 102, 241, 0.12)',
  },
});
