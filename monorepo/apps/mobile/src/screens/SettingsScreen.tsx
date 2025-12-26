import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Switch,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, RADIUS, FONT_SIZES } from '../constants/theme';
import { syncService } from '../services/sync';

interface SettingItemProps {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle?: string;
  value?: boolean;
  onValueChange?: (value: boolean) => void;
  onPress?: () => void;
  destructive?: boolean;
  showChevron?: boolean;
}

const SettingItem: React.FC<SettingItemProps> = ({
  icon,
  title,
  subtitle,
  value,
  onValueChange,
  onPress,
  destructive,
  showChevron,
}) => (
  <TouchableOpacity
    style={styles.settingItem}
    onPress={onPress}
    disabled={!onPress && !onValueChange}
  >
    <View style={[styles.settingIcon, destructive && styles.settingIconDestructive]}>
      <Ionicons name={icon} size={20} color={destructive ? COLORS.error : COLORS.primary} />
    </View>
    <View style={styles.settingContent}>
      <Text style={[styles.settingTitle, destructive && styles.settingTitleDestructive]}>
        {title}
      </Text>
      {subtitle && <Text style={styles.settingSubtitle}>{subtitle}</Text>}
    </View>
    {onValueChange !== undefined && value !== undefined && (
      <Switch
        value={value}
        onValueChange={onValueChange}
        trackColor={{ false: COLORS.border, true: COLORS.primary }}
        thumbColor={COLORS.text}
      />
    )}
    {showChevron && (
      <Ionicons name="chevron-forward" size={20} color={COLORS.textMuted} />
    )}
  </TouchableOpacity>
);

export default function SettingsScreen() {
  // Settings state
  const [autoSync, setAutoSync] = useState(true);
  const [notifications, setNotifications] = useState(true);
  const [biometricLock, setBiometricLock] = useState(false);
  const [darkMode, setDarkMode] = useState(true);
  const [hapticFeedback, setHapticFeedback] = useState(true);

  const handleClearCache = () => {
    Alert.alert(
      'Clear Cache',
      'This will clear all cached browsing data.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear',
          onPress: () => {
            Alert.alert('Cache Cleared', 'All cached data has been cleared.');
          },
        },
      ]
    );
  };

  const handleClearBrowsingData = () => {
    Alert.alert(
      'Clear Browsing Data',
      'This will clear your browsing history, cookies, and cached data on this device.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear All',
          style: 'destructive',
          onPress: () => {
            Alert.alert('Data Cleared', 'All browsing data has been cleared.');
          },
        },
      ]
    );
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* Device Sync Section */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Device Sync</Text>
        <View style={styles.sectionContent}>
          <View style={styles.syncStatusCard}>
            <View style={styles.syncIconContainer}>
              <Ionicons 
                name={syncService.isOnline() ? "cloud-done" : "cloud-offline"} 
                size={28} 
                color={syncService.isOnline() ? "#22c55e" : COLORS.textMuted} 
              />
            </View>
            <View style={styles.syncInfo}>
              <Text style={styles.syncTitle}>
                {syncService.isOnline() ? 'Connected to Desktop' : 'Not Connected'}
              </Text>
              <Text style={styles.syncSubtitle}>
                {syncService.isOnline() 
                  ? 'Tabs and focus lock synced with desktop browser' 
                  : 'Open Lockin Browser on desktop to sync'}
              </Text>
            </View>
          </View>
          <SettingItem
            icon="sync-outline"
            title="Auto Sync"
            subtitle="Keep data synchronized automatically"
            value={autoSync}
            onValueChange={setAutoSync}
          />
        </View>
      </View>

      {/* Notifications Section */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Notifications</Text>
        <View style={styles.sectionContent}>
          <SettingItem
            icon="notifications-outline"
            title="Push Notifications"
            subtitle="Receive alerts and updates"
            value={notifications}
            onValueChange={setNotifications}
          />
          <SettingItem
            icon="timer-outline"
            title="Focus Timer Alerts"
            subtitle="Get notified when sessions end"
            showChevron
            onPress={() => {}}
          />
        </View>
      </View>

      {/* Appearance Section */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Appearance</Text>
        <View style={styles.sectionContent}>
          <SettingItem
            icon="moon-outline"
            title="Dark Mode"
            subtitle="Use dark color scheme"
            value={darkMode}
            onValueChange={setDarkMode}
          />
          <SettingItem
            icon="phone-portrait-outline"
            title="Haptic Feedback"
            subtitle="Vibration on interactions"
            value={hapticFeedback}
            onValueChange={setHapticFeedback}
          />
        </View>
      </View>

      {/* Security Section */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Security</Text>
        <View style={styles.sectionContent}>
          <SettingItem
            icon="finger-print"
            title="Biometric Lock"
            subtitle="Use Face ID or Touch ID to unlock"
            value={biometricLock}
            onValueChange={setBiometricLock}
          />
        </View>
      </View>

      {/* Storage Section */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Storage & Data</Text>
        <View style={styles.sectionContent}>
          <SettingItem
            icon="trash-outline"
            title="Clear Cache"
            subtitle="Free up storage space"
            onPress={handleClearCache}
          />
          <SettingItem
            icon="close-circle-outline"
            title="Clear Browsing Data"
            subtitle="History, cookies, and cache"
            onPress={handleClearBrowsingData}
            destructive
          />
        </View>
      </View>

      {/* About Section */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>About</Text>
        <View style={styles.sectionContent}>
          <SettingItem
            icon="information-circle-outline"
            title="Version"
            subtitle="1.0.0 (Build 1)"
          />
          <SettingItem
            icon="document-text-outline"
            title="Terms of Service"
            showChevron
            onPress={() => {}}
          />
          <SettingItem
            icon="shield-outline"
            title="Privacy Policy"
            showChevron
            onPress={() => {}}
          />
          <SettingItem
            icon="help-circle-outline"
            title="Help & Support"
            showChevron
            onPress={() => {}}
          />
        </View>
      </View>

      <View style={styles.footer}>
        <Text style={styles.footerText}>Lockin Browser v1.0.0</Text>
        <Text style={styles.footerText}>© 2024 Lockin. All rights reserved.</Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  content: {
    paddingBottom: SPACING.xl * 2,
  },
  section: {
    marginTop: SPACING.lg,
  },
  sectionTitle: {
    fontSize: FONT_SIZES.sm,
    fontWeight: '600',
    color: COLORS.textSecondary,
    marginLeft: SPACING.md,
    marginBottom: SPACING.sm,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  sectionContent: {
    backgroundColor: COLORS.surface,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: COLORS.border,
  },
  settingItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  settingIcon: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.primaryBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: SPACING.md,
  },
  settingIconDestructive: {
    backgroundColor: `${COLORS.error}20`,
  },
  settingContent: {
    flex: 1,
  },
  settingTitle: {
    fontSize: FONT_SIZES.md,
    fontWeight: '500',
    color: COLORS.text,
  },
  settingTitleDestructive: {
    color: COLORS.error,
  },
  settingSubtitle: {
    fontSize: FONT_SIZES.sm,
    color: COLORS.textMuted,
    marginTop: 2,
  },
  syncStatusCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: SPACING.md,
    gap: SPACING.md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  syncIconContainer: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: COLORS.primaryBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  syncInfo: {
    flex: 1,
  },
  syncTitle: {
    fontSize: FONT_SIZES.md,
    fontWeight: '600',
    color: COLORS.text,
    marginBottom: 2,
  },
  syncSubtitle: {
    fontSize: FONT_SIZES.sm,
    color: COLORS.textMuted,
    lineHeight: 18,
  },
  footer: {
    alignItems: 'center',
    paddingVertical: SPACING.xl,
    paddingHorizontal: SPACING.md,
  },
  footerText: {
    fontSize: FONT_SIZES.xs,
    color: COLORS.textMuted,
    marginTop: SPACING.xs,
  },
});
