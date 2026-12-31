# TIMEFLOW 2027 — Android Release & Update Safety Guide

## 1. Stable Application Identity
Do **not** change these values across releases so users can install new APKs directly over existing installations without losing data:

- **App Name**: `TIMEFLOW 2027`
- **Package ID (`applicationId`)**: `com.timeflow2027.app`
- **Database Name**: `timeflow_2027_db` (IndexedDB **v4**, 8 stores)
- **WebView Origin**: `https://timeflow2027.local` (`androidScheme: "https"`, `hostname: "timeflow2027.local"`)
- **SDK Targets**: `minSdkVersion 23` (Android 6.0+), `compileSdkVersion 35`, `targetSdkVersion 35` (Android 15)

> **Critical**: Changing `applicationId`, `hostname`, `androidScheme`, or the release signing certificate will prevent in-place updates or cause Android WebView to open a fresh empty IndexedDB origin.

---

## 2. Prerequisites (Local Machine / Android Studio)
The container environment used for M7 implementation does **not** include Java JDK or the Android SDK. Run APK builds on a local machine with:

- **Node.js**: 20 LTS or 22 LTS (note: Capacitor 7 CLI is pinned for Node 20/22 compatibility)
- **JDK**: Java 17 or 21 (bundled with Android Studio)
- **Android Studio** with Android SDK Platform **35** and Build-Tools

---

## 3. Build a Debug APK
For quick testing on your phone or emulator:

```bash
npm install
npm run cap:sync
cd android
./gradlew assembleDebug
```

Windows PowerShell:
```powershell
npm install
npm run cap:sync
cd android
.\gradlew.bat assembleDebug
```

Output path:
- `android/app/build/outputs/apk/debug/app-debug.apk`

Or open Android Studio:
```bash
npm run cap:open:android
```
Then use **Build → Build Bundle(s) / APK(s) → Build APK(s)**.

---

## 4. Create & Protect Your Release Signing Key
**Never** use the debug keystore for long-term personal or distributed installs. Create one permanent release keystore and back it up safely outside the repository:

```bash
keytool -genkeypair -v \
  -keystore android/timeflow2027-release.jks \
  -alias timeflow2027 \
  -keyalg RSA \
  -keysize 2048 \
  -validity 10000
```

Configure signing using **either**:
1. Copy `android/keystore.properties.example` to `android/keystore.properties` and fill in your passwords (**gitignored — never commit!**), **or**
2. Set environment variables:
   - `TF_KEYSTORE_PATH`
   - `TF_KEYSTORE_PASSWORD`
   - `TF_KEY_ALIAS`
   - `TF_KEY_PASSWORD`

Store an encrypted backup copy of `timeflow2027-release.jks` and its passwords. If you lose the signing key, Android will refuse in-place APK upgrades signed with a different key.

---

## 5. Build a Signed Release APK
1. **Bump version** in `android/app/build.gradle`:
   - Increment `versionCode` (integer, e.g., `1` → `2` → `3`).
   - Update `versionName` (semantic string, e.g., `"1.0.0"` → `"1.1.0"`).
2. Run:
   ```bash
   npm run android:build:release
   ```
   Output path:
   - `android/app/build/outputs/apk/release/app-release.apk`
   *(If no keystore is configured, Gradle emits an unsigned `app-release-unsigned.apk` and never silently falls back to the debug key.)*
3. Verify the APK signature (optional):
   ```bash
   apksigner verify --print-certs android/app/build/outputs/apk/release/app-release.apk
   ```

---

## 6. Updating an Existing Installation Safely
1. **Back up first**: Open **TIMEFLOW 2027 → Settings → Data & Reports → Create Backup (.json)** and save the JSON file via Android Share/Files.
2. **Do NOT uninstall the old app.**
3. Install the new APK signed with the **exact same keystore**, **same `applicationId` (`com.timeflow2027.app`)**, and a **higher `versionCode`**.
4. Open the app and verify existing Office/WFH/OT records, schedules, and calendar markers are intact.

---

## 7. Data Persistence Behavior on Android
| Action | IndexedDB Data (`timeflow_2027_db` v4) |
|---|---|
| Switch tabs / close app | **Preserved** |
| Force stop app | **Preserved** |
| Reboot device | **Preserved** |
| In-place APK update (same key + higher `versionCode`) | **Preserved** |
| **Clear app data / Clear storage** | **Deleted** (restore from M6 JSON backup) |
| **Uninstall app** | **Deleted** (restore from M6 JSON backup) |

Always keep periodic M6 JSON backups outside the app (e.g., Google Drive or PC) to protect against device loss, Clear Data, or accidental uninstall.

---

## 8. Storage & Future Roadmap Note (M7 Decision)
- M7 keeps **one single authoritative database** (`timeflow_2027_db` v4 in Android WebView IndexedDB on `https://timeflow2027.local`).
- Native SQLite (`@capacitor-community/sqlite`) is intentionally **deferred** until verified on an Android SDK/JDK/emulator toolchain to avoid unverified native build failures or dual-database drift.
- M6 Excel (`.xlsx`), Vietnamese PDF (`.pdf` using offline bundled `DejaVuSans*.ttf`), and SHA-256 JSON backup export use **Capacitor Filesystem + Share** (`Directory.Cache` + `FileProvider`) so zero broad storage permissions are required.
- Browser `Notification` API is reported as unsupported inside Android WebView; reminders fall back cleanly to in-app toast notices when the app is open. Native scheduled alarms (`@capacitor/local-notifications`) can be added in M8 after testing on a real device.
