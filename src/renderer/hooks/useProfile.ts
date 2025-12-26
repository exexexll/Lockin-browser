import { useState, useEffect, useCallback } from 'react';

interface Profile {
  id: string;
  name: string;
  email: string;
  avatar: string | null;
  createdAt: Date;
  lastLogin: Date | null;
}

export function useProfile() {
  const [currentProfile, setCurrentProfile] = useState<Profile | null>(null);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);

  const refreshProfiles = useCallback(async () => {
    try {
      const [current, all] = await Promise.all([
        window.lockin.getCurrentProfile(),
        window.lockin.getProfiles(),
      ]);
      setCurrentProfile(current);
      setProfiles(all);
    } catch (error) {
      console.error('Error loading profiles:', error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshProfiles();
  }, [refreshProfiles]);

  const login = async (email: string, password: string) => {
    try {
      const result = await window.lockin.login({ email, password });
      if (result.success) {
        await refreshProfiles();
      }
      return result;
    } catch (error) {
      console.error('Error logging in:', error);
      return { success: false, error: 'Login failed' };
    }
  };

  const logout = async () => {
    try {
      await window.lockin.logout();
      setCurrentProfile(null);
      await refreshProfiles();
    } catch (error) {
      console.error('Error logging out:', error);
    }
  };

  const createProfile = async (name: string, email: string, password: string) => {
    try {
      const result = await window.lockin.createProfile({ name, email, password });
      if (result.success) {
        await refreshProfiles();
      }
      return result;
    } catch (error) {
      console.error('Error creating profile:', error);
      return { success: false, error: 'Failed to create profile' };
    }
  };

  const switchProfile = async (profileId: string) => {
    try {
      const result = await window.lockin.switchProfile(profileId);
      if (result.success) {
        await refreshProfiles();
      }
    } catch (error) {
      console.error('Error switching profile:', error);
    }
  };

  return {
    currentProfile,
    profiles,
    loading,
    login,
    logout,
    createProfile,
    switchProfile,
    refreshProfiles,
  };
}

