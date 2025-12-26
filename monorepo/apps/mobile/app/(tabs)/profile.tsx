import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
  RefreshControl,
  Switch,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../src/hooks/useAuth';
import { syncService, Device } from '../../src/services/sync';
import { AnimatedView } from '../../src/components/AnimatedView';
import { useResponsiveSize } from '../../src/hooks/useOrientation';
import { COLORS, RADIUS, SPACING } from '../../src/constants/theme';

// Use the Device type from sync service
type DeviceInfo = Device;

export default function ProfileScreen() {
  const { user, logout, isLoading } = useAuth();
  const responsive = useResponsiveSize();
  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [syncEnabled, setSyncEnabled] = useState(true);
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);

  useEffect(() => {
    loadDevices();
    
    const unsubOnline = syncService.on('device:online', (device: DeviceInfo) => {
      setDevices(prev => [...prev.filter(d => d.id !== device.id), device]);
    });
    
    const unsubOffline = syncService.on('device:offline', (deviceId: string) => {
      setDevices(prev => prev.map(d => 
        d.id === deviceId ? { ...d, is_online: false } : d
      ));
    });

    return () => {
      unsubOnline();
      unsubOffline();
    };
  }, []);

  const loadDevices = async () => {
    // Check if sync service is authenticated
    if (!syncService.isAuthenticated()) {
      // Use cached devices if available
      const cached = syncService.getCachedDevices();
      if (cached.length > 0) {
        setDevices(cached);
      }
      return;
    }

    try {
      const deviceList = await syncService.getDevices();
      setDevices(deviceList);
    } catch (error) {
      console.error('[Profile] Failed to load devices:', error);
      // Fall back to cached devices
      const cached = syncService.getCachedDevices();
      if (cached.length > 0) {
        setDevices(cached);
      }
    }
  };

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadDevices();
    setRefreshing(false);
  }, []);

  const handleLogout = () => {
    Alert.alert(
      'Sign Out',
      'Are you sure you want to sign out? You will need to sign in again to sync with your desktop.',
      [
        { text: 'Cancel', style: 'cancel' },
        { 
          text: 'Sign Out', 
          style: 'destructive',
          onPress: logout,
        },
      ]
    );
  };

  const getDeviceIcon = (type: string) => {
    switch (type) {
      case 'desktop':
        return <Ionicons name="desktop-outline" size={20} color={COLORS.textSecondary} />;
      case 'mobile':
        return <Ionicons name="phone-portrait-outline" size={20} color={COLORS.textSecondary} />;
      default:
        return <Ionicons name="globe-outline" size={20} color={COLORS.textSecondary} />;
    }
  };

  if (!user) {
    return (
      <View style={styles.container}>
        <View style={styles.emptyState}>
          <Ionicons name="person-outline" size={48} color={COLORS.textMuted} />
          <Text style={styles.emptyText}>Not logged in</Text>
        </View>
      </View>
    );
  }

  const onlineDevices = devices.filter(d => d.is_online).length;

  return (
    <ScrollView 
      style={styles.container} 
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          tintColor={COLORS.primary}
        />
      }
    >
      {/* Profile Header */}
      <AnimatedView type="fadeSlideUp" style={styles.profileHeader}>
        <View style={styles.avatarContainer}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>
              {user.name?.charAt(0).toUpperCase() || '?'}
            </Text>
          </View>
          <View style={styles.onlineIndicator} />
        </View>
        <Text style={[styles.userName, { fontSize: responsive.fontSize.xxl }]}>
          {user.name}
        </Text>
        <Text style={[styles.userEmail, { fontSize: responsive.fontSize.md }]}>
          {user.email}
        </Text>
        <View style={styles.badgeRow}>
          <View style={styles.subscriptionBadge}>
            <Ionicons name="star" size={12} color={COLORS.primary} />
            <Text style={styles.subscriptionText}>
              {user.subscription_tier.toUpperCase()}
            </Text>
          </View>
          <View style={styles.syncBadge}>
            <Ionicons name="sync" size={12} color={COLORS.success} />
            <Text style={styles.syncBadgeText}>
              {onlineDevices} Online
            </Text>
          </View>
        </View>
      </AnimatedView>

      {/* Sync Status Card */}
      <AnimatedView type="fadeSlideUp" delay={50} style={styles.syncCard}>
        <View style={styles.syncCardHeader}>
          <View style={styles.syncCardIcon}>
            <Ionicons name="cloud-outline" size={24} color={COLORS.primary} />
          </View>
          <View style={styles.syncCardInfo}>
            <Text style={styles.syncCardTitle}>Real-time Sync</Text>
            <Text style={styles.syncCardSubtitle}>
              {syncEnabled ? 'Connected to cloud' : 'Sync disabled'}
            </Text>
          </View>
          <Switch
            value={syncEnabled}
            onValueChange={setSyncEnabled}
            trackColor={{ false: COLORS.border, true: COLORS.primaryBg }}
            thumbColor={syncEnabled ? COLORS.primary : COLORS.textMuted}
          />
        </View>
      </AnimatedView>

      {/* Connected Devices */}
      <AnimatedView type="fadeSlideUp" delay={100} style={styles.section}>
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { fontSize: responsive.fontSize.lg }]}>
            Connected Devices
          </Text>
          <Text style={styles.sectionBadge}>{devices.length}</Text>
        </View>
        {devices.length === 0 ? (
          <View style={styles.emptyDevices}>
            <Ionicons name="desktop-outline" size={32} color={COLORS.textMuted} />
            <Text style={styles.noDevicesText}>No devices connected</Text>
            <Text style={styles.noDevicesHint}>
              Sign in on your desktop browser to sync
            </Text>
          </View>
        ) : (
          devices.map((device, index) => (
            <AnimatedView 
              key={device.id} 
              type="fadeSlideUp" 
              delay={150 + index * 30}
              style={styles.deviceItem}
            >
              <View style={styles.deviceInfo}>
                <View style={[
                  styles.deviceIcon,
                  device.is_online && styles.deviceIconOnline
                ]}>
                  {getDeviceIcon(device.type)}
                </View>
                <View style={styles.deviceDetails}>
                  <Text style={styles.deviceName}>{device.name}</Text>
                  <Text style={styles.deviceMeta}>
                    {device.platform} • {device.app_version || 'v1.0.0'}
                  </Text>
                </View>
              </View>
              <View style={[
                styles.deviceStatus,
                device.is_online && styles.deviceStatusOnline,
              ]}>
                <View style={[
                  styles.statusDot,
                  device.is_online && styles.statusDotOnline,
                ]} />
                <Text style={[
                  styles.statusText,
                  device.is_online && styles.statusTextOnline,
                ]}>
                  {device.is_online ? 'Online' : 'Offline'}
                </Text>
              </View>
            </AnimatedView>
          ))
        )}
      </AnimatedView>

      {/* Settings */}
      <AnimatedView type="fadeSlideUp" delay={200} style={styles.section}>
        <Text style={[styles.sectionTitle, { fontSize: responsive.fontSize.lg }]}>
          Preferences
        </Text>
        
        <View style={styles.settingItem}>
          <View style={styles.settingLeft}>
            <View style={[styles.settingIcon, { backgroundColor: COLORS.infoBg }]}>
              <Ionicons name="notifications-outline" size={18} color={COLORS.info} />
            </View>
            <Text style={styles.settingText}>Push Notifications</Text>
          </View>
          <Switch
            value={notificationsEnabled}
            onValueChange={setNotificationsEnabled}
            trackColor={{ false: COLORS.border, true: COLORS.primaryBg }}
            thumbColor={notificationsEnabled ? COLORS.primary : COLORS.textMuted}
          />
        </View>
        
        <TouchableOpacity style={styles.settingItem} activeOpacity={0.7}>
          <View style={styles.settingLeft}>
            <View style={[styles.settingIcon, { backgroundColor: COLORS.warningBg }]}>
              <Ionicons name="color-palette-outline" size={18} color={COLORS.warning} />
            </View>
            <Text style={styles.settingText}>Appearance</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={COLORS.textMuted} />
        </TouchableOpacity>
        
        <TouchableOpacity style={styles.settingItem} activeOpacity={0.7}>
          <View style={styles.settingLeft}>
            <View style={[styles.settingIcon, { backgroundColor: COLORS.successBg }]}>
              <Ionicons name="shield-outline" size={18} color={COLORS.success} />
            </View>
            <Text style={styles.settingText}>Privacy & Security</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={COLORS.textMuted} />
        </TouchableOpacity>
        
        <TouchableOpacity style={styles.settingItem} activeOpacity={0.7}>
          <View style={styles.settingLeft}>
            <View style={[styles.settingIcon, { backgroundColor: 'rgba(139, 92, 246, 0.15)' }]}>
              <Ionicons name="help-circle-outline" size={18} color="#8b5cf6" />
            </View>
            <Text style={styles.settingText}>Help & Support</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={COLORS.textMuted} />
        </TouchableOpacity>
      </AnimatedView>

      {/* Logout Button */}
      <AnimatedView type="fadeSlideUp" delay={300} style={styles.logoutSection}>
        <TouchableOpacity
          style={styles.logoutButton}
          onPress={handleLogout}
          disabled={isLoading}
          activeOpacity={0.7}
        >
          <Ionicons name="log-out-outline" size={20} color={COLORS.error} />
          <Text style={styles.logoutText}>Sign Out</Text>
        </TouchableOpacity>
        
        <Text style={styles.versionText}>Lockin Browser v1.0.0</Text>
      </AnimatedView>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  content: {
    padding: SPACING.lg,
    paddingBottom: 100,
  },
  emptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: SPACING.md,
  },
  emptyText: {
    color: COLORS.textMuted,
    fontSize: 16,
  },
  profileHeader: {
    alignItems: 'center',
    paddingVertical: SPACING.xl,
    marginBottom: SPACING.lg,
  },
  avatarContainer: {
    position: 'relative',
    marginBottom: SPACING.lg,
  },
  avatar: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: COLORS.primaryBorder,
  },
  avatarText: {
    color: COLORS.text,
    fontSize: 36,
    fontWeight: '700',
  },
  onlineIndicator: {
    position: 'absolute',
    bottom: 4,
    right: 4,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: COLORS.success,
    borderWidth: 3,
    borderColor: COLORS.background,
  },
  userName: {
    color: COLORS.text,
    fontWeight: '700',
    marginBottom: 4,
    letterSpacing: -0.5,
  },
  userEmail: {
    color: COLORS.textMuted,
    marginBottom: SPACING.md,
  },
  badgeRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  subscriptionBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.primaryBg,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs + 2,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
  },
  subscriptionText: {
    color: COLORS.primary,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  syncBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.successBg,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs + 2,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    borderColor: COLORS.successBorder,
  },
  syncBadgeText: {
    color: COLORS.success,
    fontSize: 11,
    fontWeight: '600',
  },
  syncCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.lg,
    marginBottom: SPACING.xl,
  },
  syncCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  syncCardIcon: {
    width: 48,
    height: 48,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.primaryBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: SPACING.md,
  },
  syncCardInfo: {
    flex: 1,
  },
  syncCardTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 2,
  },
  syncCardSubtitle: {
    color: COLORS.textMuted,
    fontSize: 13,
  },
  section: {
    marginBottom: SPACING.xl,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACING.md,
  },
  sectionTitle: {
    color: COLORS.text,
    fontWeight: '600',
  },
  sectionBadge: {
    backgroundColor: COLORS.surface,
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: '600',
    paddingHorizontal: SPACING.sm,
    paddingVertical: 2,
    borderRadius: RADIUS.sm,
    overflow: 'hidden',
  },
  emptyDevices: {
    alignItems: 'center',
    paddingVertical: SPACING.xxl,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  noDevicesText: {
    color: COLORS.textSecondary,
    fontSize: 15,
    fontWeight: '500',
    marginTop: SPACING.md,
  },
  noDevicesHint: {
    color: COLORS.textMuted,
    fontSize: 13,
    marginTop: 4,
  },
  deviceItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    padding: SPACING.lg,
    borderRadius: RADIUS.lg,
    marginBottom: SPACING.sm,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  deviceInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  deviceIcon: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceActive,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: SPACING.md,
  },
  deviceIconOnline: {
    backgroundColor: COLORS.primaryBg,
  },
  deviceDetails: {
    flex: 1,
  },
  deviceName: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '600',
    marginBottom: 2,
  },
  deviceMeta: {
    color: COLORS.textMuted,
    fontSize: 12,
  },
  deviceStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: SPACING.sm + 2,
    paddingVertical: SPACING.xs + 2,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.surfaceActive,
  },
  deviceStatusOnline: {
    backgroundColor: COLORS.successBg,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.textMuted,
  },
  statusDotOnline: {
    backgroundColor: COLORS.success,
  },
  statusText: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: '600',
  },
  statusTextOnline: {
    color: COLORS.success,
  },
  settingItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    padding: SPACING.lg,
    borderRadius: RADIUS.lg,
    marginBottom: SPACING.sm,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  settingLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  settingIcon: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingText: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '500',
  },
  logoutSection: {
    marginTop: SPACING.lg,
    alignItems: 'center',
    paddingBottom: SPACING.xl,
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    backgroundColor: COLORS.errorBg,
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.xxl,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.errorBorder,
    marginBottom: SPACING.lg,
  },
  logoutText: {
    color: COLORS.error,
    fontSize: 15,
    fontWeight: '600',
  },
  versionText: {
    color: COLORS.textDisabled,
    fontSize: 12,
  },
});
