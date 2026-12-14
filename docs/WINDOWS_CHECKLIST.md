# قائمة جهاز الحزب (Windows) — Party PC checklist

For the owner. Claude wrote this list and never runs these steps: they change Windows itself. Do them on the party's PC, together
with docs/SETUP.md «٧. التشغيل الفعلي» / "7. Production setup". Tick each line when done and checked.

<div dir="rtl">

العلامات: 🛡️ = نافذة PowerShell بخيار **Run as administrator** · بدون علامة = إعدادات Windows أو نافذة عادية.

## ١. تشفير القرص (BitLocker)

قاعدة البيانات والصور الشخصية غير مشفرة داخل البرنامج نفسه، لذلك يجب تشفير القرص كله. إذا سُرق الجهاز أو القرص لا يمكن قراءته.

- [ ] نسخة Windows هي **Pro** (أو Enterprise / Education). اعرفها من: الإعدادات ← النظام ← حول (About) ← «الإصدار».
      نسخة **Home** لا فيها BitLocker؛ أحيانًا فيها «تشفير الجهاز» (Device encryption) فقط وعلى بعض الأجهزة. الأفضل الترقية إلى Pro.
- [ ] شغّل BitLocker على القرص `C:`: ابحث في قائمة ابدأ عن **Manage BitLocker** ← **Turn on BitLocker**.
- [ ] عند سؤال «كيف تحفظ مفتاح الاسترداد» اختر **اطبعه** (Print). مفتاح الاسترداد ٤٨ رقمًا؛ ضع الورقة في الخزنة (البند ٦).
      **لا تختر** حفظه في حساب Microsoft.
- [ ] اختر **Encrypt entire drive** (تشفير القرص كله)، وانتظر حتى ينتهي.
- [ ] 🛡️ تحقق. يجب أن يظهر `Protection On` و`Percentage Encrypted: 100%`:

<div dir="ltr">

```powershell
manage-bde -status C:
```

</div>

## ٢. حساب Windows وقفل الشاشة

- [ ] حساب Windows **واحد** لموظف المكتب، بكلمة مرور قوية لا يعرفها غيره. نفس هذا الحساب هو الذي يفتح نافذة
      «Run as administrator» في خطوات التشغيل الفعلي: مهمتا النسخ والتشغيل تُسجَّلان باسم الحساب الذي ينفذهما.
- [ ] لا توجد حسابات أخرى مستخدمة على الجهاز (الإعدادات ← الحسابات ← «مستخدمون آخرون»)، وحساب Guest غير مفعّل.
- [ ] قفل تلقائي: الإعدادات ← التخصيص ← شاشة القفل ← **شاشة التوقف (Screen saver)**: اختر أي شاشة، المدة **٥ دقائق**،
      وعلّم **On resume, display logon screen** (اطلب كلمة المرور عند العودة).
- [ ] تعوّد على قفل الشاشة عند ترك الجهاز: زر Windows + `L`.
- [ ] تحديثات Windows تعمل (الإعدادات ← Windows Update)، و«أمان Windows» (Windows Security) يقول إن الحماية مفعّلة.

## ٣. مجلد المشروع لصاحبه فقط

- [ ] نُفذت الخطوة ١٣ من «التشغيل الفعلي» (`icacls`).
- [ ] تحقق. يجب أن تظهر ثلاثة أسماء فقط: اسم حسابك و`NT AUTHORITY\SYSTEM` و`BUILTIN\Administrators`:

<div dir="ltr">

```powershell
icacls C:\asyut-members
```

</div>

## ٤. القرص الخارجي

- [ ] قرص خارجي **خاص بالنسخ فقط**، عليه اسم واضح، ومساره هو `BACKUP_EXTERNAL_DIR` في `.env` (نفس حرف القرص دائمًا).
- [ ] يكون موصلًا وقت النسخة اليومية (الساعة ٢ صباحًا، أو عند تشغيل الجهاز). إذا لم يكن موصلًا تُعمل النسخة على الجهاز فقط
      ويظهر تنبيه لمدير النظام في لوحة التحكم.
- [ ] النسخ عليه مشفرة أصلًا بكلمة مرور النسخ؛ لكن لا تتركه مع ورقة المفاتيح في مكان واحد أبدًا.

## ٥. المهمتان التلقائيتان

- [ ] نُفذت الخطوتان ١١ و١٢ من «التشغيل الفعلي».
- [ ] تحقق. يجب أن تظهر المهمتان بحالة `Ready` أو `Running`:

<div dir="ltr">

```powershell
Get-ScheduledTask -TaskName 'Asyut Members - daily backup', 'Asyut Members - app' | Select-Object TaskName, State
```

</div>

- [ ] أعد تشغيل الجهاز، وادخل إلى Windows، وافتح <http://localhost:3000>: يجب أن يفتح البرنامج بدون أي أمر.
- [ ] في اليوم التالي: آخر سطر في سجل النسخ يقول إن النسخة نجحت:

<div dir="ltr">

```powershell
Get-Content C:\asyut-members\backups\backup-log.txt -Tail 1
```

</div>

## ٦. الورقة في الخزنة

- [ ] ورقة مكتوبة **بخط اليد** فيها: `BACKUP_PASSWORD` و`NATIONAL_ID_KEY` و`NATIONAL_ID_HMAC_KEY` و`ID_CARD_IMAGE_KEY`
      (الخطوة ١٨)، ومعها ورقة مفتاح استرداد BitLocker (البند ١).
- [ ] في ظرف مغلق، في خزنة، **بعيدًا عن القرص الخارجي**. لا صورة بالموبايل، ولا ملف على الجهاز، ولا رسالة.
- [ ] مكتوب من يعرف مكانها (شخصان على الأكثر).
- [ ] اختبار الاسترجاع نجح بهذه القيم (الخطوة ١٧).

## ٧. كل شهر

- [ ] اختبار الاسترجاع ([RESTORE_TEST.md](RESTORE_TEST.md)) وتسجيله.
- [ ] `npm.cmd run check:production` يقول `ALL CHECKS PASSED`.
- [ ] تحديثات Windows مثبتة، والجهاز أعيد تشغيله.
- [ ] الورقة ما زالت في الخزنة.

</div>

---

## English

Marks: 🛡️ = PowerShell window with **Run as administrator** · no mark = Windows Settings or a normal window.

### 1. Disk encryption (BitLocker)

The app does not encrypt the database or the photos itself, so the whole disk must be encrypted: a stolen PC or disk can't be read.

- [ ] Windows is **Pro** (or Enterprise / Education): Settings → System → About → "Edition". **Home** has no BitLocker; on some PCs
      it has "Device encryption" only. Upgrading to Pro is best.
- [ ] Turn BitLocker on for `C:`: search the Start menu for **Manage BitLocker** → **Turn on BitLocker**.
- [ ] When asked how to back up the recovery key, choose **Print**. The recovery key is 48 digits; put the paper in the safe
      (item 6). **Don't** choose saving it to a Microsoft account.
- [ ] Choose **Encrypt entire drive** and wait until it finishes.
- [ ] 🛡️ Check. It must show `Protection On` and `Percentage Encrypted: 100%`:

```powershell
manage-bde -status C:
```

### 2. Windows account and screen lock

- [ ] **One** Windows account for the office worker, with a strong password nobody else knows. The same account opens the
      "Run as administrator" window in the production steps: the backup and app tasks are registered for the account that runs them.
- [ ] No other accounts in use on the PC (Settings → Accounts → "Other users"); the Guest account is off.
- [ ] Automatic lock: Settings → Personalization → Lock screen → **Screen saver**: any screen saver, **5 minutes**, and tick
      **On resume, display logon screen**.
- [ ] Lock the screen when leaving the PC: Windows key + `L`.
- [ ] Windows Update works (Settings → Windows Update) and Windows Security says protection is on.

### 3. Project folder for its owner only

- [ ] Step 13 of the production setup (`icacls`) is done.
- [ ] Check. Only three names must show: your account, `NT AUTHORITY\SYSTEM` and `BUILTIN\Administrators`:

```powershell
icacls C:\asyut-members
```

### 4. External drive

- [ ] An external drive **for backups only**, clearly labelled; its folder is `BACKUP_EXTERNAL_DIR` in `.env` (always the same drive letter).
- [ ] Connected at backup time (02:00, or when the PC starts). When it isn't, the backup is made on the PC only and the Super Admin's
      dashboard shows a warning.
- [ ] The backups on it are already encrypted with the backup password; still, never keep it in the same place as the paper with the keys.

### 5. The two tasks

- [ ] Steps 11 and 12 of the production setup are done.
- [ ] Check. Both tasks must show `Ready` or `Running`:

```powershell
Get-ScheduledTask -TaskName 'Asyut Members - daily backup', 'Asyut Members - app' | Select-Object TaskName, State
```

- [ ] Restart the PC, log on, open <http://localhost:3000>: the app must open without any command.
- [ ] The next day, the last line of the backup log says the backup worked:

```powershell
Get-Content C:\asyut-members\backups\backup-log.txt -Tail 1
```

### 6. The paper in the safe

- [ ] A **handwritten** paper with `BACKUP_PASSWORD`, `NATIONAL_ID_KEY`, `NATIONAL_ID_HMAC_KEY` and `ID_CARD_IMAGE_KEY` (step 18), with
      the BitLocker recovery key paper (item 1).
- [ ] In a sealed envelope, in a safe, **away from the external drive**. No phone photo, no file on the PC, no message.
- [ ] Written down who knows where it is (two people at most).
- [ ] The restore test passed with these values (step 17).

### 7. Every month

- [ ] Restore test ([RESTORE_TEST.md](RESTORE_TEST.md)), written in its table.
- [ ] `npm.cmd run check:production` says `ALL CHECKS PASSED`.
- [ ] Windows updates installed and the PC restarted.
- [ ] The paper is still in the safe.
