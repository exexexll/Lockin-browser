import { ipcMain, BrowserWindow, safeStorage } from 'electron';
import { DatabaseService } from './database';
import * as crypto from 'crypto';

interface SavedCredential {
  id: string;
  domain: string;
  username: string;
  password: string; // Encrypted
  createdAt: string;
  updatedAt: string;
}

// Singleton to track if IPC handlers are registered
let ipcHandlersRegistered = false;

export class PasswordManager {
  private db: DatabaseService;
  private mainWindow: BrowserWindow;
  private static instance: PasswordManager | null = null;

  constructor(mainWindow: BrowserWindow, db: DatabaseService) {
    this.mainWindow = mainWindow;
    this.db = db;
    
    // Only set up IPC handlers once (for the first instance)
    if (!ipcHandlersRegistered) {
      PasswordManager.instance = this;
      this.setupIPC();
      ipcHandlersRegistered = true;
    }
    
    this.initializeDatabase();
  }

  private initializeDatabase(): void {
    // Create passwords table if not exists
    this.db.run(`
      CREATE TABLE IF NOT EXISTS saved_passwords (
        id TEXT PRIMARY KEY,
        domain TEXT NOT NULL,
        username TEXT NOT NULL,
        password_encrypted TEXT NOT NULL,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        profile_id TEXT,
        UNIQUE(domain, username)
      )
    `);

    // Create autofill data table
    this.db.run(`
      CREATE TABLE IF NOT EXISTS autofill_data (
        id TEXT PRIMARY KEY,
        field_type TEXT NOT NULL,
        field_name TEXT,
        value_encrypted TEXT NOT NULL,
        profile_id TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `);
  }

  private setupIPC(): void {
    // Save credentials
    ipcMain.handle('save-credentials', async (_, data: { domain: string; username: string; password: string }) => {
      return this.saveCredentials(data.domain, data.username, data.password);
    });

    // Get credentials for domain
    ipcMain.handle('get-credentials', async (_, domain: string) => {
      return this.getCredentialsForDomain(domain);
    });

    // Get all saved passwords (for settings)
    ipcMain.handle('get-all-passwords', async () => {
      return this.getAllPasswords();
    });

    // Delete saved password
    ipcMain.handle('delete-password', async (_, id: string) => {
      return this.deletePassword(id);
    });

    // Check if credentials exist for domain
    ipcMain.handle('has-credentials', async (_, domain: string) => {
      const creds = this.getCredentialsForDomain(domain);
      return creds.length > 0;
    });

    // Save autofill data
    ipcMain.handle('save-autofill', async (_, data: { fieldType: string; fieldName: string; value: string }) => {
      return this.saveAutofillData(data.fieldType, data.fieldName, data.value);
    });

    // Get autofill suggestions
    ipcMain.handle('get-autofill', async (_, fieldType: string) => {
      return this.getAutofillSuggestions(fieldType);
    });
  }

  private encrypt(text: string): string {
    if (safeStorage.isEncryptionAvailable()) {
      const encrypted = safeStorage.encryptString(text);
      return encrypted.toString('base64');
    }
    // Fallback: basic encryption (not as secure)
    const key = crypto.scryptSync('lockin-browser-key', 'salt', 32);
    const iv = crypto.randomBytes(16);
    const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
    let encrypted = cipher.update(text, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    return iv.toString('hex') + ':' + encrypted;
  }

  private decrypt(encryptedText: string): string {
    if (safeStorage.isEncryptionAvailable() && !encryptedText.includes(':')) {
      const buffer = Buffer.from(encryptedText, 'base64');
      return safeStorage.decryptString(buffer);
    }
    // Fallback decryption
    const [ivHex, encrypted] = encryptedText.split(':');
    if (!ivHex || !encrypted) return '';
    const key = crypto.scryptSync('lockin-browser-key', 'salt', 32);
    const iv = Buffer.from(ivHex, 'hex');
    const decipher = crypto.createDecipheriv('aes-256-cbc', key, iv);
    let decrypted = decipher.update(encrypted, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  }

  private extractDomain(url: string): string {
    try {
      const urlObj = new URL(url);
      return urlObj.hostname;
    } catch {
      return url;
    }
  }

  saveCredentials(domain: string, username: string, password: string): { success: boolean; id?: string } {
    try {
      const cleanDomain = this.extractDomain(domain);
      const encryptedPassword = this.encrypt(password);
      const id = crypto.randomUUID();

      this.db.run(`
        INSERT INTO saved_passwords (id, domain, username, password_encrypted, updated_at)
        VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(domain, username) DO UPDATE SET
          password_encrypted = excluded.password_encrypted,
          updated_at = CURRENT_TIMESTAMP
      `, [id, cleanDomain, username, encryptedPassword]);

      return { success: true, id };
    } catch (error) {
      console.error('Error saving credentials:', error);
      return { success: false };
    }
  }

  getCredentialsForDomain(domain: string): { username: string; password: string }[] {
    try {
      const cleanDomain = this.extractDomain(domain);
      const results = this.db.all<{ username: string; password_encrypted: string }>(
        `SELECT username, password_encrypted FROM saved_passwords WHERE domain = ?`,
        [cleanDomain]
      );

      return results.map(r => ({
        username: r.username,
        password: this.decrypt(r.password_encrypted),
      }));
    } catch (error) {
      console.error('Error getting credentials:', error);
      return [];
    }
  }

  getAllPasswords(): { id: string; domain: string; username: string; createdAt: string }[] {
    try {
      return this.db.all<{ id: string; domain: string; username: string; created_at: string }>(
        `SELECT id, domain, username, created_at FROM saved_passwords ORDER BY domain`
      ).map(r => ({
        id: r.id,
        domain: r.domain,
        username: r.username,
        createdAt: r.created_at,
      }));
    } catch (error) {
      console.error('Error getting all passwords:', error);
      return [];
    }
  }

  deletePassword(id: string): boolean {
    try {
      this.db.run(`DELETE FROM saved_passwords WHERE id = ?`, [id]);
      return true;
    } catch (error) {
      console.error('Error deleting password:', error);
      return false;
    }
  }

  saveAutofillData(fieldType: string, fieldName: string, value: string): boolean {
    try {
      const id = crypto.randomUUID();
      const encryptedValue = this.encrypt(value);

      this.db.run(`
        INSERT OR REPLACE INTO autofill_data (id, field_type, field_name, value_encrypted)
        VALUES (?, ?, ?, ?)
      `, [id, fieldType, fieldName, encryptedValue]);

      return true;
    } catch (error) {
      console.error('Error saving autofill data:', error);
      return false;
    }
  }

  getAutofillSuggestions(fieldType: string): string[] {
    try {
      const results = this.db.all<{ value_encrypted: string }>(
        `SELECT DISTINCT value_encrypted FROM autofill_data WHERE field_type = ? LIMIT 10`,
        [fieldType]
      );

      return results.map(r => this.decrypt(r.value_encrypted)).filter(Boolean);
    } catch (error) {
      console.error('Error getting autofill suggestions:', error);
      return [];
    }
  }

  // Update password for existing credentials (detects password change)
  updateCredentials(domain: string, username: string, newPassword: string): { success: boolean } {
    try {
      const cleanDomain = this.extractDomain(domain);
      const encryptedPassword = this.encrypt(newPassword);
      
      // Check if this username exists for this domain
      const existing = this.db.get<{ id: string }>(
        `SELECT id FROM saved_passwords WHERE domain = ? AND username = ?`,
        [cleanDomain, username]
      );
      
      if (existing) {
        // Update the password
        this.db.run(`
          UPDATE saved_passwords 
          SET password_encrypted = ?, updated_at = CURRENT_TIMESTAMP
          WHERE domain = ? AND username = ?
        `, [encryptedPassword, cleanDomain, username]);
        console.log(`[PasswordManager] Updated password for ${username}@${cleanDomain}`);
        return { success: true };
      } else {
        // Create new entry
        return this.saveCredentials(domain, username, newPassword);
      }
    } catch (error) {
      console.error('Error updating credentials:', error);
      return { success: false };
    }
  }

  // Check if password has changed
  hasPasswordChanged(domain: string, username: string, password: string): boolean {
    try {
      const cleanDomain = this.extractDomain(domain);
      const existing = this.db.get<{ password_encrypted: string }>(
        `SELECT password_encrypted FROM saved_passwords WHERE domain = ? AND username = ?`,
        [cleanDomain, username]
      );
      
      if (!existing) return true; // New credential
      
      const savedPassword = this.decrypt(existing.password_encrypted);
      return savedPassword !== password;
    } catch {
      return false;
    }
  }

  // Inject autofill script into page
  getAutofillScript(savedCredentials: { username: string; password: string }[] = []): string {
    return `
(function() {
  'use strict';
  
  // Prevent double initialization
  if (window.__LOCKIN_AUTOFILL_INITIALIZED__) return;
  window.__LOCKIN_AUTOFILL_INITIALIZED__ = true;
  
  const SAVED_CREDENTIALS = ${JSON.stringify(savedCredentials)};
  let savePromptShown = false;
  let dropdownVisible = false;
  let ignoreNextBlur = false;
  
  // Styles for autofill UI
  const style = document.createElement('style');
  style.textContent = \`
    .lockin-autofill-dropdown {
      position: absolute;
      background: #1a1a2e;
      border: 1px solid rgba(99, 102, 241, 0.3);
      border-radius: 8px;
      box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4);
      z-index: 999999;
      min-width: 250px;
      overflow: hidden;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    }
    
    .lockin-autofill-header {
      padding: 8px 12px;
      background: linear-gradient(135deg, rgba(99, 102, 241, 0.2), rgba(139, 92, 246, 0.1));
      border-bottom: 1px solid rgba(255, 255, 255, 0.1);
      display: flex;
      align-items: center;
      gap: 8px;
    }
    
    .lockin-autofill-header svg {
      width: 16px;
      height: 16px;
      fill: #6366f1;
    }
    
    .lockin-autofill-header span {
      font-size: 11px;
      color: rgba(255, 255, 255, 0.7);
      font-weight: 500;
    }
    
    .lockin-autofill-item {
      padding: 10px 12px;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 2px;
      transition: background 0.15s;
    }
    
    .lockin-autofill-item:hover {
      background: rgba(99, 102, 241, 0.15);
    }
    
    .lockin-autofill-username {
      font-size: 13px;
      color: white;
      font-weight: 500;
    }
    
    .lockin-autofill-domain {
      font-size: 11px;
      color: rgba(255, 255, 255, 0.5);
    }
    
    .lockin-save-prompt {
      position: fixed;
      top: 20px;
      right: 20px;
      background: #1a1a2e;
      border: 1px solid rgba(99, 102, 241, 0.3);
      border-radius: 12px;
      box-shadow: 0 8px 32px rgba(0, 0, 0, 0.5);
      z-index: 999999;
      width: 320px;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      animation: slideIn 0.3s ease;
    }
    
    @keyframes slideIn {
      from { transform: translateY(-20px); opacity: 0; }
      to { transform: translateY(0); opacity: 1; }
    }
    
    @keyframes slideOut {
      from { transform: translateY(0); opacity: 1; }
      to { transform: translateY(-20px); opacity: 0; }
    }
    
    .lockin-save-prompt-header {
      padding: 12px 16px;
      background: linear-gradient(135deg, rgba(99, 102, 241, 0.2), rgba(139, 92, 246, 0.1));
      border-radius: 12px 12px 0 0;
      display: flex;
      align-items: center;
      gap: 10px;
    }
    
    .lockin-save-prompt-icon {
      width: 32px;
      height: 32px;
      background: linear-gradient(135deg, #6366f1, #8b5cf6);
      border-radius: 8px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    
    .lockin-save-prompt-icon svg {
      width: 18px;
      height: 18px;
      fill: white;
    }
    
    .lockin-save-prompt-title {
      font-size: 14px;
      font-weight: 600;
      color: white;
    }
    
    .lockin-save-prompt-subtitle {
      font-size: 12px;
      color: rgba(255, 255, 255, 0.6);
    }
    
    .lockin-save-prompt-body {
      padding: 16px;
    }
    
    .lockin-save-prompt-field {
      background: rgba(0, 0, 0, 0.3);
      border-radius: 6px;
      padding: 10px 12px;
      margin-bottom: 8px;
    }
    
    .lockin-save-prompt-label {
      font-size: 10px;
      color: rgba(255, 255, 255, 0.5);
      text-transform: uppercase;
      margin-bottom: 4px;
    }
    
    .lockin-save-prompt-value {
      font-size: 13px;
      color: white;
    }
    
    .lockin-save-prompt-buttons {
      display: flex;
      gap: 8px;
      margin-top: 12px;
    }
    
    .lockin-save-prompt-btn {
      flex: 1;
      padding: 10px;
      border: none;
      border-radius: 8px;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      transition: all 0.15s;
    }
    
    .lockin-save-prompt-btn-primary {
      background: linear-gradient(135deg, #6366f1, #8b5cf6);
      color: white;
    }
    
    .lockin-save-prompt-btn-primary:hover {
      transform: translateY(-1px);
      box-shadow: 0 4px 12px rgba(99, 102, 241, 0.4);
    }
    
    .lockin-save-prompt-btn-secondary {
      background: rgba(255, 255, 255, 0.1);
      color: rgba(255, 255, 255, 0.7);
    }
    
    .lockin-save-prompt-btn-secondary:hover {
      background: rgba(255, 255, 255, 0.15);
    }
  \`;
  document.head.appendChild(style);
  
  let currentDropdown = null;
  let focusedInput = null;
  let hideTimeout = null;
  
  // Find password and username inputs
  function findLoginInputs() {
    const passwordInput = document.querySelector('input[type="password"]:not([autocomplete="new-password"])');
    if (!passwordInput) return null;
    
    const form = passwordInput.closest('form');
    const container = form || document;
    
    const usernameInput = container.querySelector(
      'input[type="email"], ' +
      'input[autocomplete="username"], ' +
      'input[autocomplete="email"], ' +
      'input[name*="user" i], ' +
      'input[name*="email" i], ' +
      'input[name*="login" i], ' +
      'input[id*="user" i], ' +
      'input[id*="email" i]'
    );
    
    return { usernameInput, passwordInput, form };
  }
  
  // Show autofill dropdown - using safe DOM manipulation (no innerHTML for CSP)
  function showAutofillDropdown(input) {
    if (SAVED_CREDENTIALS.length === 0) return;
    
    // Clear any pending hide
    if (hideTimeout) {
      clearTimeout(hideTimeout);
      hideTimeout = null;
    }
    
    // Don't recreate if already visible for same input
    if (currentDropdown && focusedInput === input) return;
    
    hideAutofillDropdown(true);
    focusedInput = input;
    dropdownVisible = true;
    
    const rect = input.getBoundingClientRect();
    const dropdown = document.createElement('div');
    dropdown.className = 'lockin-autofill-dropdown';
    dropdown.id = 'lockin-autofill-dropdown';
    dropdown.style.position = 'fixed'; // Use fixed position for more reliable placement
    dropdown.style.top = (rect.bottom + 4) + 'px';
    dropdown.style.left = rect.left + 'px';
    dropdown.style.minWidth = Math.max(250, rect.width) + 'px';
    
    // Prevent dropdown from causing blur
    dropdown.addEventListener('mousedown', (e) => {
      e.preventDefault();
      ignoreNextBlur = true;
    });
    
    // Create header using safe DOM methods
    const header = document.createElement('div');
    header.className = 'lockin-autofill-header';
    
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M12 1L3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm0 10.99h7c-.53 4.12-3.28 7.79-7 8.94V12H5V6.3l7-3.11v8.8z');
    svg.appendChild(path);
    header.appendChild(svg);
    
    const headerText = document.createElement('span');
    headerText.textContent = 'Lockin Password Manager';
    header.appendChild(headerText);
    dropdown.appendChild(header);
    
    // Create credential items
    SAVED_CREDENTIALS.forEach((cred, index) => {
      const item = document.createElement('div');
      item.className = 'lockin-autofill-item';
      item.setAttribute('tabindex', '0');
      
      const usernameSpan = document.createElement('span');
      usernameSpan.className = 'lockin-autofill-username';
      usernameSpan.textContent = cred.username;
      item.appendChild(usernameSpan);
      
      const domainSpan = document.createElement('span');
      domainSpan.className = 'lockin-autofill-domain';
      domainSpan.textContent = window.location.hostname;
      item.appendChild(domainSpan);
      
      item.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        fillCredentials(cred);
        hideAutofillDropdown(true);
      });
      
      item.addEventListener('mousedown', (e) => {
        e.preventDefault();
        ignoreNextBlur = true;
      });
      
      dropdown.appendChild(item);
    });
    
    document.body.appendChild(dropdown);
    currentDropdown = dropdown;
  }
  
  function hideAutofillDropdown(immediate = false) {
    if (hideTimeout) {
      clearTimeout(hideTimeout);
      hideTimeout = null;
    }
    
    if (immediate) {
      if (currentDropdown) {
        currentDropdown.remove();
        currentDropdown = null;
        focusedInput = null;
        dropdownVisible = false;
      }
    } else {
      // Delay hide to allow click events to process
      hideTimeout = setTimeout(() => {
        if (currentDropdown) {
          currentDropdown.remove();
          currentDropdown = null;
          focusedInput = null;
          dropdownVisible = false;
        }
      }, 150);
    }
  }
  
  // Fill credentials into form
  function fillCredentials(cred) {
    const inputs = findLoginInputs();
    if (!inputs) return;
    
    if (inputs.usernameInput) {
      inputs.usernameInput.value = cred.username;
      inputs.usernameInput.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (inputs.passwordInput) {
      inputs.passwordInput.value = cred.password;
      inputs.passwordInput.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }
  
  // Show save password prompt - using safe DOM manipulation (no innerHTML for CSP)
  function showSavePrompt(username, password, isUpdate = false) {
    // Remove any existing prompt
    const existingPrompt = document.getElementById('lockin-save-prompt-container');
    if (existingPrompt) existingPrompt.remove();
    
    savePromptShown = true;
    
    const prompt = document.createElement('div');
    prompt.id = 'lockin-save-prompt-container';
    prompt.className = 'lockin-save-prompt';
    
    // Header
    const header = document.createElement('div');
    header.className = 'lockin-save-prompt-header';
    
    const iconDiv = document.createElement('div');
    iconDiv.className = 'lockin-save-prompt-icon';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z');
    svg.appendChild(path);
    iconDiv.appendChild(svg);
    header.appendChild(iconDiv);
    
    const titleDiv = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'lockin-save-prompt-title';
    title.textContent = isUpdate ? 'Update password?' : 'Save password?';
    titleDiv.appendChild(title);
    
    const subtitle = document.createElement('div');
    subtitle.className = 'lockin-save-prompt-subtitle';
    subtitle.textContent = window.location.hostname;
    titleDiv.appendChild(subtitle);
    header.appendChild(titleDiv);
    prompt.appendChild(header);
    
    // Body
    const body = document.createElement('div');
    body.className = 'lockin-save-prompt-body';
    
    // Username field
    const usernameField = document.createElement('div');
    usernameField.className = 'lockin-save-prompt-field';
    const usernameLabel = document.createElement('div');
    usernameLabel.className = 'lockin-save-prompt-label';
    usernameLabel.textContent = 'Username';
    usernameField.appendChild(usernameLabel);
    const usernameValue = document.createElement('div');
    usernameValue.className = 'lockin-save-prompt-value';
    usernameValue.textContent = username;
    usernameField.appendChild(usernameValue);
    body.appendChild(usernameField);
    
    // Password field
    const passwordField = document.createElement('div');
    passwordField.className = 'lockin-save-prompt-field';
    const passwordLabel = document.createElement('div');
    passwordLabel.className = 'lockin-save-prompt-label';
    passwordLabel.textContent = 'Password';
    passwordField.appendChild(passwordLabel);
    const passwordValue = document.createElement('div');
    passwordValue.className = 'lockin-save-prompt-value';
    passwordValue.textContent = '••••••••';
    passwordField.appendChild(passwordValue);
    body.appendChild(passwordField);
    
    // Buttons
    const buttons = document.createElement('div');
    buttons.className = 'lockin-save-prompt-buttons';
    
    const neverBtn = document.createElement('button');
    neverBtn.className = 'lockin-save-prompt-btn lockin-save-prompt-btn-secondary';
    neverBtn.textContent = 'Never';
    neverBtn.addEventListener('click', () => {
      prompt.remove();
      savePromptShown = false;
    });
    buttons.appendChild(neverBtn);
    
    const saveBtn = document.createElement('button');
    saveBtn.className = 'lockin-save-prompt-btn lockin-save-prompt-btn-primary';
    saveBtn.textContent = isUpdate ? 'Update' : 'Save Password';
    saveBtn.addEventListener('click', () => {
      // Send via console message (caught by main process)
      console.log('__LOCKIN_SAVE_CREDS__' + JSON.stringify({
        domain: window.location.hostname,
        username: username,
        password: password,
        isUpdate: isUpdate
      }));
      prompt.remove();
      savePromptShown = false;
      clearPendingCredentials();
      
      // Show success feedback
      showSuccessToast(isUpdate ? 'Password updated' : 'Password saved');
    });
    buttons.appendChild(saveBtn);
    body.appendChild(buttons);
    prompt.appendChild(body);
    
    document.body.appendChild(prompt);
    
    // Auto-hide after 30 seconds (longer for user to respond)
    setTimeout(() => {
      if (prompt.parentNode) {
        prompt.remove();
        savePromptShown = false;
      }
    }, 30000);
  }
  
  // Show success toast notification
  function showSuccessToast(message) {
    const toast = document.createElement('div');
    toast.style.cssText = \`
      position: fixed;
      bottom: 20px;
      right: 20px;
      background: linear-gradient(135deg, #10b981, #059669);
      color: white;
      padding: 12px 20px;
      border-radius: 8px;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      font-size: 13px;
      font-weight: 500;
      z-index: 999999;
      animation: slideIn 0.3s ease;
      box-shadow: 0 4px 12px rgba(16, 185, 129, 0.4);
    \`;
    toast.textContent = '✓ ' + message;
    document.body.appendChild(toast);
    
    setTimeout(() => {
      toast.style.animation = 'slideOut 0.3s ease forwards';
      setTimeout(() => toast.remove(), 300);
    }, 3000);
  }
  
  // Track credentials for save prompt
  let pendingCredentials = { username: '', password: '' };
  
  // Listen for input changes to track credentials
  document.addEventListener('input', function(e) {
    const input = e.target;
    if (!(input instanceof HTMLInputElement)) return;
    
    const inputs = findLoginInputs();
    if (!inputs) return;
    
    if (input === inputs.usernameInput) {
      pendingCredentials.username = input.value;
    } else if (input === inputs.passwordInput) {
      pendingCredentials.password = input.value;
    }
  }, true);
  
  // Store pending credentials to persist across page navigation
  function storePendingCredentials(username, password) {
    try {
      sessionStorage.setItem('__lockin_pending_creds__', JSON.stringify({
        domain: window.location.hostname,
        username: username,
        password: password,
        timestamp: Date.now()
      }));
    } catch(e) {}
  }
  
  function getPendingCredentials() {
    try {
      const data = sessionStorage.getItem('__lockin_pending_creds__');
      if (!data) return null;
      const creds = JSON.parse(data);
      // Only valid for 60 seconds and same domain
      if (Date.now() - creds.timestamp > 60000) {
        sessionStorage.removeItem('__lockin_pending_creds__');
        return null;
      }
      if (creds.domain !== window.location.hostname) {
        return null;
      }
      return creds;
    } catch(e) {
      return null;
    }
  }
  
  function clearPendingCredentials() {
    try {
      sessionStorage.removeItem('__lockin_pending_creds__');
    } catch(e) {}
  }
  
  // Check for pending credentials on page load (from previous form submit)
  setTimeout(() => {
    const pending = getPendingCredentials();
    if (pending && pending.username && pending.password) {
      const existingCred = SAVED_CREDENTIALS.find(c => c.username === pending.username);
      
      if (!existingCred) {
        // New credential
        showSavePrompt(pending.username, pending.password, false);
      } else if (existingCred.password !== pending.password) {
        // Password changed
        showSavePrompt(pending.username, pending.password, true);
      }
      // Note: Don't clear pending credentials yet - wait for user action
    }
  }, 1500);

  // Listen for login form submissions
  document.addEventListener('submit', function(e) {
    const form = e.target;
    if (!(form instanceof HTMLFormElement)) return;
    
    const inputs = findLoginInputs();
    if (!inputs || !inputs.passwordInput) return;
    
    const username = inputs.usernameInput?.value || pendingCredentials.username || '';
    const password = inputs.passwordInput.value || pendingCredentials.password || '';
    
    if (username && password && password.length >= 4) {
      // Store pending credentials - will be checked on next page
      // This handles both new credentials AND password updates
      storePendingCredentials(username, password);
    }
  }, true);
  
  // Also trigger on Enter key in password field
  document.addEventListener('keydown', function(e) {
    if (e.key !== 'Enter') return;
    
    const input = e.target;
    if (!(input instanceof HTMLInputElement)) return;
    if (input.type !== 'password') return;
    
    const inputs = findLoginInputs();
    if (!inputs || !inputs.passwordInput) return;
    
    const username = inputs.usernameInput?.value || pendingCredentials.username || '';
    const password = inputs.passwordInput.value || '';
    
    if (username && password && password.length >= 4) {
      // Store pending credentials - will be checked on next page
      storePendingCredentials(username, password);
    }
  }, true);
  
  // Show autofill on focus
  document.addEventListener('focus', function(e) {
    const input = e.target;
    if (!(input instanceof HTMLInputElement)) return;
    
    const inputs = findLoginInputs();
    if (!inputs) return;
    
    if (input === inputs.usernameInput || input === inputs.passwordInput) {
      // Small delay to prevent flash
      setTimeout(() => {
        showAutofillDropdown(input);
      }, 100);
    }
  }, true);
  
  // Hide dropdown on blur (with exception for dropdown clicks)
  document.addEventListener('blur', function(e) {
    const input = e.target;
    if (!(input instanceof HTMLInputElement)) return;
    
    if (ignoreNextBlur) {
      ignoreNextBlur = false;
      return;
    }
    
    // Delay hiding to allow click events to process
    hideAutofillDropdown(false);
  }, true);
  
  // Hide dropdown on click outside
  document.addEventListener('click', function(e) {
    const target = e.target;
    
    // Don't hide if clicking inside dropdown
    if (currentDropdown && currentDropdown.contains(target)) {
      return;
    }
    
    // Don't hide if clicking on the input that triggered the dropdown
    const inputs = findLoginInputs();
    if (inputs && (target === inputs.usernameInput || target === inputs.passwordInput)) {
      return;
    }
    
    hideAutofillDropdown(true);
  });
  
  // Also hide on escape key
  document.addEventListener('keydown', function(e) {
    if (e.key === 'Escape' && currentDropdown) {
      hideAutofillDropdown(true);
    }
  });
  
  // Auto-fill if only one credential and form is empty
  setTimeout(() => {
    const inputs = findLoginInputs();
    if (inputs && SAVED_CREDENTIALS.length === 1) {
      if (!inputs.usernameInput?.value && !inputs.passwordInput?.value) {
        // Auto-fill after a short delay
        fillCredentials(SAVED_CREDENTIALS[0]);
      }
    }
  }, 500);
  
  console.log('[Lockin] Password autofill active');
})();
    `.trim();
  }
}

