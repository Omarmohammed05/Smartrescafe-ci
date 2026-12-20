# بناء النسخ المثبتة (Installers)

كل الأوامر من جوه فولدر المشروع.

## ١) ماك — الأولوية (عمر بيجرّب على MacBook Air)

الـ dmg بيتعمل على ماك فقط، لأن أبل بتعمل الـ dmg بأداة `hdiutil` اللي مش موجودة على لينكس.
اللي اتبني هنا على لينكس: تطبيق ماك كامل (Apple Silicon و Intel) مضموم في ملفين zip، وبيشتغل على الماك مباشرة بعد فك الضغط.

```bash
npm install
npm run dist:mac        # dmg + arm64 + x64، على جهاز ماك
```

لو البناء على ماك أول مرة: `xcode-select --install` مرة واحدة بس.

### تشغيل النسخة اللي اتبنت هنا (بدون dmg)
1. فك ضغط `dist/SmartResCafe-0.1.0-arm64.zip` (للماك الجديد) أو `dist/SmartResCafe-0.1.0-x64.zip` (للإنتل).
2. اسحب `Smart ResCafe.app` لمجلد Applications.
3. أول مرة: كليك يمين على التطبيق → Open، أو من التيرمنال:
   ```bash
   xattr -dr com.apple.quarantine "/Applications/Smart ResCafe.app"
   ```
   السبب: النسخة مش موقّعة بشهادة أبل (التوقيع محتاج Apple Developer ID).

## ٢) ويندوز

```bash
npm run dist:win        # NSIS installer: dist/SmartResCafe-Setup-0.1.0.exe
```

## ٣) لينكس

```bash
npm run dist:linux      # AppImage + deb
```

## ملاحظات

- **better-sqlite3** موديول native: `electron-builder` بيعيد بناءه لكل منصة ولقوس المعالج لوحده (`@electron/rebuild`). متعملش نسخ الملفات بين المنصات يدوي.
- البيانات بتتحفظ في مجلد المستخدم (`app.getPath('userData')/data`)، مش جوه التطبيق:
  - ماك: `~/Library/Application Support/Smart ResCafe/data`
  - ويندوز: `%APPDATA%\Smart ResCafe\data`
- ملف الترخيص بيتقرأ من نفس مجلد البيانات، والتجربة الصامتة ٧ أيام بتبدأ من أول تشغيل.
- التوقيع: نسخة ماك مش موقّعة ولا notarized (محتاج حساب Apple Developer). ويندوز مش موقّع كمان، فهيظهر تحذير SmartScreen.
- الأيقونة: `build/icon.png` (٥١٢×٥١٢). لو عايز .icns أو .ico مخصوص، حطّهم في `build/`.
