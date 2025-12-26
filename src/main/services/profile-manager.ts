import { v4 as uuidv4 } from 'uuid';
import bcrypt from 'bcryptjs';
import { DatabaseService } from './database';
import { syncService } from './sync-service';

export interface Profile {
  id: string;
  name: string;
  email: string;
  avatar: string | null;
  createdAt: Date;
  lastLogin: Date | null;
  cloudConnected?: boolean;
}

export class ProfileManager {
  private db: DatabaseService;
  private currentProfileId: string | null = null;

  constructor(db: DatabaseService) {
    this.db = db;
    
    // Try to restore last logged in profile
    const lastProfileId = this.db.getSetting('last_profile_id');
    if (lastProfileId) {
      const profile = this.db.getProfileById(lastProfileId);
      if (profile) {
        this.currentProfileId = lastProfileId;
      }
    }
  }

  async createProfile(
    name: string, 
    email: string, 
    password: string,
    avatar?: string
  ): Promise<{ success: boolean; profile?: Profile; error?: string }> {
    // Validate input
    if (!name.trim()) {
      return { success: false, error: 'Name is required' };
    }
    if (!email.trim() || !email.includes('@')) {
      return { success: false, error: 'Valid email is required' };
    }
    if (password.length < 6) {
      return { success: false, error: 'Password must be at least 6 characters' };
    }

    // Check if email already exists
    const existing = this.db.getProfileByEmail(email.toLowerCase().trim());
    if (existing) {
      return { success: false, error: 'Email already registered' };
    }

    try {
      const id = uuidv4();
      const passwordHash = await bcrypt.hash(password, 12);
      
      this.db.createProfile(id, name.trim(), email.toLowerCase().trim(), passwordHash, avatar);
      this.currentProfileId = id;
      this.db.updateProfileLastLogin(id);
      this.db.setSetting('last_profile_id', id);

      // Initialize privacy settings for this profile
      this.db.updatePrivacySettings(id, {
        block_trackers: true,
        block_ads: true,
        do_not_track: true,
        clear_on_exit: false,
        https_only: true,
      });

      // Try to register with cloud sync (non-blocking)
      let cloudConnected = false;
      try {
        await syncService.register(email.toLowerCase().trim(), password, name.trim());
        cloudConnected = true;
      } catch (cloudError) {
        console.log('Cloud registration failed (will try login):', cloudError);
        // Try login in case they already have cloud account
        try {
          await syncService.login(email.toLowerCase().trim(), password);
          cloudConnected = true;
        } catch {
          console.log('Cloud login also failed - user can enable sync later');
        }
      }

      return {
        success: true,
        profile: {
          id,
          name: name.trim(),
          email: email.toLowerCase().trim(),
          avatar: avatar || null,
          createdAt: new Date(),
          lastLogin: new Date(),
          cloudConnected,
        },
      };
    } catch (error) {
      console.error('Error creating profile:', error);
      return { success: false, error: 'Failed to create profile' };
    }
  }

  async login(email: string, password: string): Promise<{ success: boolean; profile?: Profile; error?: string }> {
    if (!email || !password) {
      return { success: false, error: 'Email and password required' };
    }

    const user = this.db.getProfileByEmail(email.toLowerCase().trim());
    if (!user) {
      return { success: false, error: 'Invalid email or password' };
    }

    const validPassword = await bcrypt.compare(password, user.password_hash);
    if (!validPassword) {
      return { success: false, error: 'Invalid email or password' };
    }

    this.currentProfileId = user.id;
    this.db.updateProfileLastLogin(user.id);
    this.db.setSetting('last_profile_id', user.id);

    // Try to authenticate with cloud sync (non-blocking)
    let cloudConnected = false;
    try {
      await syncService.login(email.toLowerCase().trim(), password);
      cloudConnected = true;
    } catch (cloudError) {
      console.log('Cloud login failed - user can enable sync manually');
      // Try register in case they haven't registered yet
      try {
        await syncService.register(email.toLowerCase().trim(), password, user.name);
        cloudConnected = true;
      } catch {
        console.log('Cloud registration also failed');
      }
    }

    return {
      success: true,
      profile: {
        id: user.id,
        name: user.name,
        email: user.email,
        avatar: user.avatar,
        createdAt: new Date(user.created_at),
        lastLogin: new Date(),
        cloudConnected,
      },
    };
  }

  logout(): { success: boolean } {
    this.currentProfileId = null;
    this.db.setSetting('last_profile_id', null);
    // Also logout from cloud sync
    syncService.logout();
    return { success: true };
  }

  getCurrentProfile(): Profile | null {
    if (!this.currentProfileId) return null;
    
    const user = this.db.getProfileById(this.currentProfileId);
    if (!user) return null;

    return {
      id: user.id,
      name: user.name,
      email: user.email,
      avatar: user.avatar,
      createdAt: new Date(user.created_at),
      lastLogin: user.last_login ? new Date(user.last_login) : null,
    };
  }

  getCurrentProfileId(): string | null {
    return this.currentProfileId;
  }

  getAllProfiles(): Profile[] {
    const profiles = this.db.getAllProfiles();
    return profiles.map(p => ({
      id: p.id,
      name: p.name,
      email: p.email,
      avatar: p.avatar,
      createdAt: new Date(p.created_at),
      lastLogin: p.last_login ? new Date(p.last_login) : null,
    }));
  }

  switchProfile(profileId: string): { success: boolean; profile?: Profile; error?: string } {
    const user = this.db.getProfileById(profileId);
    if (!user) {
      return { success: false, error: 'Profile not found' };
    }

    this.currentProfileId = profileId;
    this.db.updateProfileLastLogin(profileId);
    this.db.setSetting('last_profile_id', profileId);

    return {
      success: true,
      profile: {
        id: user.id,
        name: user.name,
        email: user.email,
        avatar: user.avatar,
        createdAt: new Date(user.created_at),
        lastLogin: new Date(),
      },
    };
  }

  updateProfile(id: string, data: { name?: string; avatar?: string }): { success: boolean; error?: string } {
    const user = this.db.getProfileById(id);
    if (!user) {
      return { success: false, error: 'Profile not found' };
    }

    try {
      this.db.updateProfile(id, data);
      return { success: true };
    } catch (error) {
      console.error('Error updating profile:', error);
      return { success: false, error: 'Failed to update profile' };
    }
  }

  async changePassword(id: string, currentPassword: string, newPassword: string): Promise<{ success: boolean; error?: string }> {
    const user = this.db.getProfileById(id);
    if (!user) {
      return { success: false, error: 'Profile not found' };
    }

    const validPassword = await bcrypt.compare(currentPassword, user.password_hash);
    if (!validPassword) {
      return { success: false, error: 'Current password is incorrect' };
    }

    if (newPassword.length < 6) {
      return { success: false, error: 'New password must be at least 6 characters' };
    }

    try {
      const newPasswordHash = await bcrypt.hash(newPassword, 12);
      // Update password in database
      this.db.updateProfile(id, { password_hash: newPasswordHash } as any);
      return { success: true };
    } catch (error) {
      console.error('Error changing password:', error);
      return { success: false, error: 'Failed to change password' };
    }
  }

  deleteProfile(profileId: string): { success: boolean; error?: string } {
    const user = this.db.getProfileById(profileId);
    if (!user) {
      return { success: false, error: 'Profile not found' };
    }

    try {
      this.db.deleteProfile(profileId);
      
      // If deleting current profile, log out
      if (this.currentProfileId === profileId) {
        this.currentProfileId = null;
        this.db.setSetting('last_profile_id', null);
      }

      return { success: true };
    } catch (error) {
      console.error('Error deleting profile:', error);
      return { success: false, error: 'Failed to delete profile' };
    }
  }

  getProfileStats(profileId: string): {
    totalSessions: number;
    totalFocusTime: number;
    averageFocusScore: number;
    bookmarksCount: number;
    historyCount: number;
  } {
    const sessions = this.db.getAllSessions(profileId);
    const bookmarks = this.db.getBookmarks(profileId);
    const history = this.db.getHistory(profileId, 10000);

    let totalFocusTime = 0;
    let totalFocusScore = 0;
    let scoredSessions = 0;

    for (const session of sessions) {
      if (session.started_at && session.ended_at) {
        const duration = new Date(session.ended_at).getTime() - new Date(session.started_at).getTime();
        totalFocusTime += duration;
      }
      if (session.focus_score !== null) {
        totalFocusScore += session.focus_score;
        scoredSessions++;
      }
    }

    return {
      totalSessions: sessions.length,
      totalFocusTime: Math.round(totalFocusTime / 60000), // in minutes
      averageFocusScore: scoredSessions > 0 ? Math.round(totalFocusScore / scoredSessions) : 0,
      bookmarksCount: bookmarks.length,
      historyCount: history.length,
    };
  }
}
