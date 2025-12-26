# Product Requirements Document (PRD)
# Lockin Browser - macOS Distribution

**Version:** 1.0  
**Date:** December 25, 2024  
**Status:** Approved  
**Target:** macOS DMG Distribution (No Code Signing)

---

## 1. Executive Summary

### 1.1 Objective
Package Lockin Browser as a downloadable macOS application (.dmg) for distribution via website.

### 1.2 Status
- **Build Infrastructure:** ✅ Established (electron-builder.yml created)
- **Package Scripts:** ✅ Added to package.json
- **Workflow Cleanup:** ✅ Completed (All workflow code and UI removed)
- **Sync Service:** 🔶 Code established, pending backend deployment

---

## 2. Implementation Progress

### 2.1 Completed Tasks
- [x] Removed all Workflow V1 and V2 code from backend and frontend.
- [x] Cleaned up IPC handlers and preload APIs.
- [x] Removed unused React components and styles related to workflows.
- [x] Created `electron-builder.yml` with macOS DMG configuration.
- [x] Updated `package.json` with macOS build and package scripts.

### 2.2 Pending Assets (Required for Build)
The following assets are required in the `assets/` directory before running the build:
- `icon.icns`: The macOS application icon (generate from icon.svg).
- `dmg-background.png`: Background image for the DMG installer (540x380px).

---

## 3. Build & Distribution Commands

Use the following commands to create the distribution packages:

```bash
# Build for Apple Silicon (M1/M2/M3)
npm run package:mac:arm64

# Build for Intel Macs
npm run package:mac:x64

# Build for both architectures
npm run package:mac:all
```

The output will be generated in the `release/` directory.

---

## 4. First-Launch Experience (Gatekeeper)

Since the app is not currently code-signed, users must:
1. Download and open the DMG.
2. Drag "Lockin Browser" to Applications.
3. **Right-click** "Lockin Browser" in Applications and select **Open**.
4. Click **Open** in the security confirmation dialog.

---

## 5. Backend & Sync Strategy

- **AI Service:** Remains functional using local storage for OpenAI API keys.
- **User Accounts:** Infrastructure planned for future implementation.
- **Sync Service:** `src/main/services/sync-service.ts` is integrated and ready to connect once the backend API is deployed.

