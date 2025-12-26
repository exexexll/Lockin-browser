import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  ScrollView,
} from 'react-native';
import { Link, router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../src/hooks/useAuth';
import { AnimatedView } from '../../src/components/AnimatedView';
import { useResponsiveSize } from '../../src/hooks/useOrientation';
import { COLORS, RADIUS, SPACING } from '../../src/constants/theme';

export default function RegisterScreen() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const { register, isLoading, error, clearError, devBypass } = useAuth();
  const responsive = useResponsiveSize();

  // DEV ONLY - Bypass auth for testing
  const handleDevBypass = () => {
    devBypass();
    router.replace('/(tabs)');
  };

  const handleRegister = async () => {
    // Validation
    if (!name.trim()) {
      setLocalError('Please enter your name');
      return;
    }
    if (!email.trim()) {
      setLocalError('Please enter your email');
      return;
    }
    if (password.length < 8) {
      setLocalError('Password must be at least 8 characters');
      return;
    }
    if (password !== confirmPassword) {
      setLocalError('Passwords do not match');
      return;
    }

    setLocalError(null);
    const result = await register(email.trim(), password, name.trim());
    if (result.success) {
      router.replace('/(tabs)');
    }
  };

  const displayError = localError || error;
  const clearErrors = () => {
    setLocalError(null);
    clearError();
  };

  const isFormValid = name.trim() && email.trim() && password.length >= 8 && password === confirmPassword;

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView 
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.content}>
          {/* Header */}
          <AnimatedView type="fadeSlideUp" style={styles.header}>
            <Text style={[styles.title, { fontSize: responsive.fontSize.xxl }]}>
              Create Account
            </Text>
            <Text style={[styles.subtitle, { fontSize: responsive.fontSize.md }]}>
              Join Lockin and start focusing
            </Text>
          </AnimatedView>

          {/* Form */}
          <AnimatedView type="fadeSlideUp" delay={100} style={styles.form}>
            {displayError && (
              <View style={styles.errorContainer}>
                <Text style={styles.errorText}>{displayError}</Text>
                <TouchableOpacity onPress={clearErrors}>
                  <Text style={styles.dismissText}>✕</Text>
                </TouchableOpacity>
              </View>
            )}

            <View style={styles.inputContainer}>
              <Text style={styles.label}>Full Name</Text>
              <TextInput
                style={styles.input}
                placeholder="John Doe"
                placeholderTextColor="rgba(255,255,255,0.3)"
                value={name}
                onChangeText={setName}
                autoCapitalize="words"
                editable={!isLoading}
              />
            </View>

            <View style={styles.inputContainer}>
              <Text style={styles.label}>Email</Text>
              <TextInput
                style={styles.input}
                placeholder="you@example.com"
                placeholderTextColor="rgba(255,255,255,0.3)"
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
                editable={!isLoading}
              />
            </View>

            <View style={styles.inputContainer}>
              <Text style={styles.label}>Password</Text>
              <TextInput
                style={styles.input}
                placeholder="At least 8 characters"
                placeholderTextColor="rgba(255,255,255,0.3)"
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                editable={!isLoading}
                textContentType="newPassword"
                autoComplete="new-password"
              />
              {password.length > 0 && password.length < 8 && (
                <Text style={styles.hint}>Password must be at least 8 characters</Text>
              )}
            </View>

            <View style={styles.inputContainer}>
              <Text style={styles.label}>Confirm Password</Text>
              <TextInput
                style={styles.input}
                placeholder="Re-enter password"
                placeholderTextColor="rgba(255,255,255,0.3)"
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                secureTextEntry
                editable={!isLoading}
                onSubmitEditing={handleRegister}
                textContentType="newPassword"
                autoComplete="new-password"
              />
              {confirmPassword.length > 0 && password !== confirmPassword && (
                <Text style={styles.hintError}>Passwords do not match</Text>
              )}
            </View>

            <TouchableOpacity
              style={[styles.registerButton, (!isFormValid || isLoading) && styles.registerButtonDisabled]}
              onPress={handleRegister}
              disabled={!isFormValid || isLoading}
              activeOpacity={0.8}
            >
              {isLoading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.registerButtonText}>Create Account</Text>
              )}
            </TouchableOpacity>
          </AnimatedView>

          {/* Login Link */}
          <AnimatedView type="fadeSlideUp" delay={200} style={styles.loginContainer}>
            <Text style={styles.loginText}>Already have an account? </Text>
            <Link href="/(auth)/login" asChild>
              <TouchableOpacity>
                <Text style={styles.loginLink}>Sign In</Text>
              </TouchableOpacity>
            </Link>
          </AnimatedView>

          {/* DEV BYPASS - Remove before production */}
          <AnimatedView type="fadeSlideUp" delay={300} style={styles.devBypassContainer}>
            <TouchableOpacity
              style={styles.devBypassButton}
              onPress={handleDevBypass}
              activeOpacity={0.7}
            >
              <Ionicons name="flask-outline" size={16} color="#eab308" />
              <Text style={styles.devBypassText}>🔧 DEV BYPASS (Skip Auth)</Text>
            </TouchableOpacity>
          </AnimatedView>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  content: {
    padding: SPACING.xl,
  },
  header: {
    alignItems: 'center',
    marginBottom: SPACING.xxxl,
    marginTop: SPACING.xxxl + SPACING.lg,
  },
  title: {
    color: COLORS.text,
    fontWeight: '700',
    marginBottom: SPACING.sm,
    letterSpacing: -0.5,
  },
  subtitle: {
    color: COLORS.textMuted,
  },
  form: {
    marginBottom: SPACING.xl,
  },
  errorContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.errorBg,
    padding: SPACING.md + 2,
    borderRadius: RADIUS.md,
    marginBottom: SPACING.xl,
    borderWidth: 1,
    borderColor: COLORS.errorBorder,
  },
  errorText: {
    color: COLORS.error,
    flex: 1,
    fontSize: 14,
  },
  dismissText: {
    color: COLORS.error,
    fontSize: 16,
    paddingLeft: SPACING.md,
  },
  inputContainer: {
    marginBottom: SPACING.xl,
  },
  label: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '500',
    marginBottom: SPACING.sm,
    marginLeft: 4,
  },
  input: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    paddingHorizontal: SPACING.lg + 2,
    paddingVertical: SPACING.lg,
    color: COLORS.text,
    fontSize: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  hint: {
    color: COLORS.textMuted,
    fontSize: 12,
    marginTop: SPACING.xs + 2,
    marginLeft: 4,
  },
  hintError: {
    color: COLORS.error,
    fontSize: 12,
    marginTop: SPACING.xs + 2,
    marginLeft: 4,
  },
  registerButton: {
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.lg,
    paddingVertical: SPACING.lg,
    alignItems: 'center',
    marginTop: SPACING.sm,
  },
  registerButtonDisabled: {
    opacity: 0.5,
  },
  registerButtonText: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
  },
  loginContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: SPACING.xxxl + SPACING.lg,
  },
  loginText: {
    color: COLORS.textMuted,
    fontSize: 14,
  },
  loginLink: {
    color: COLORS.primary,
    fontSize: 14,
    fontWeight: '600',
  },
  devBypassContainer: {
    marginTop: SPACING.xl,
    alignItems: 'center',
    marginBottom: SPACING.xl,
  },
  devBypassButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 20,
    backgroundColor: 'rgba(234, 179, 8, 0.15)',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(234, 179, 8, 0.3)',
  },
  devBypassText: {
    color: '#eab308',
    fontSize: 12,
    fontWeight: '500',
  },
});
