# نظام عضوية المنظمة السياسية — محافظة أسيوط

**[العربية](#العربية) · [English](#english)**

---

<a id="العربية"></a>

<div dir="rtl">

## ما هو النظام؟

نظام داخلي على جهاز المكتب (Windows) لتسجيل أعضاء الحزب في محافظة أسيوط والبحث عنهم وطباعة استماراتهم ومتابعة الفعاليات.
الواجهة عربية بالكامل. لا يستخدم النظام أي خدمة خارجية على الإنترنت أثناء التشغيل.

> **تحذير:** النظام الآن للتجربة **ببيانات وهمية فقط**. لا تُدخل بيانات حقيقية قبل موافقة الحزب والمراجعة القانونية
> (قانون حماية البيانات الشخصية ١٥١ لسنة ٢٠٢٠)، وقبل إنهاء «٧. التشغيل الفعلي» و«٨. قبل البيانات الحقيقية» في الأسفل.

## ١. البرامج المطلوبة

| البرنامج | الإصدار | ملاحظة |
|---|---|---|
| Windows | 10 أو 11 | |
| [Node.js](https://nodejs.org) | 22 LTS أو أحدث | يأتي معه `npm` |
| [PostgreSQL](https://www.postgresql.org/download/windows/) | 16 | احفظ كلمة مرور المستخدم `postgres` عند التثبيت |
| [Git](https://git-scm.com) | أي إصدار حديث | لتنزيل المشروع |
| [7-Zip](https://www.7-zip.org) | 64-bit | للنسخ الاحتياطي المشفر |
| Google Chrome | حديث | للاختبارات الآلية فقط |

## ٢. التثبيت

كل الأوامر في **PowerShell** داخل مجلد المشروع. الإنترنت مطلوب للتثبيت و`build` فقط (المكتبات والخط)، وليس للتشغيل.

**أ. نزّل المشروع والمكتبات.** المشروع لا يوجد على الإنترنت: انسخه من ملف النقل (`git bundle`، انظر «قبل الخطوة ١» في «٧. التشغيل الفعلي»):

<div dir="ltr">

```powershell
git clone E:\asyut-members.bundle C:\asyut-members
cd C:\asyut-members
npm.cmd ci
```

</div>

> هذا القسم لجهاز **التجربة والتطوير** ببيانات وهمية. لجهاز الحزب اتبع «٧. التشغيل الفعلي».

**ب. أنشئ قاعدة البيانات.** سيطلب كلمة مرور `postgres`. الخيار `-v dev=1` **للتطوير فقط** (يسمح لـ`members_app` بإنشاء قواعد للاختبارات)؛ لا تستخدمه على جهاز الحزب أبدًا:

<div dir="ltr">

```powershell
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -h localhost -v db=members_db -v dev=1 -f scripts/db/create-db.sql
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -h localhost -c "\password members_app"
```

</div>

الأمر الثاني يطلب كلمة مرور **جديدة** لمستخدم البرنامج `members_app` مرتين، ثم كلمة مرور `postgres`. (الكتابة لا تظهر على الشاشة.)

**ج. ملف الإعدادات `.env`**

<div dir="ltr">

```powershell
Copy-Item .env.example .env
npm.cmd run keys -- --write
notepad .env
```

</div>

الأمر الثاني يكتب مفاتيح التشفير الثلاثة. في Notepad اكتب:

- `DATABASE_URL`: ضع كلمة مرور `members_app` مكان `CHANGE_ME`. إذا كان فيها رمز من `@ : / ? # % &` فاكتبه مشفرًا (مثلًا `@` تصبح `%40`).
- `TEST_DATABASE_URL`: نفس كلمة المرور (للاختبارات).
- `SEED_ADMIN_PASSWORD` و`SEED_DEMO_PASSWORD`: ١٠ أحرف على الأقل، حروف وأرقام.
- `BACKUP_PASSWORD` و`BACKUP_EXTERNAL_DIR`: انظر النسخ الاحتياطي.

لا تضع `.env` في Git ولا ترسله لأحد.

**د. الجداول والبيانات الوهمية**

<div dir="ltr">

```powershell
npm.cmd run db:deploy
npm.cmd run db:seed
```

</div>

يضيف الأمر الثاني ٥٬٠٠٠ عضو وهمي و٦٠ فعالية وأربعة حسابات. يعمل على قاعدة فارغة فقط.

**هـ. التشغيل**

<div dir="ltr">

```powershell
npm.cmd run build
npm.cmd start
```

</div>

افتح <http://localhost:3000>. لإيقاف البرنامج اضغط `Ctrl + C`. (للتطوير استخدم `npm.cmd run dev` بدل الأمرين.)
البرنامج متاح من **هذا الجهاز فقط**، وليس من أجهزة أخرى على الشبكة.

## ٣. الحسابات التجريبية

| المستخدم | الصلاحية | يرى | كلمة المرور |
|---|---|---|---|
| `admin` | مدير النظام | كل شيء | `SEED_ADMIN_PASSWORD` |
| `org` | مسؤول التنظيم | كل المراكز، مع التصدير | `SEED_DEMO_PASSWORD` |
| `entry` | إدخال بيانات | مركز ديروط | `SEED_DEMO_PASSWORD` |
| `viewer` | قراءة فقط | مركز منفلوط، بدون موبايل | `SEED_DEMO_PASSWORD` |

بعد ٥ محاولات دخول خاطئة يتوقف الحساب ١٥ دقيقة.

## ٤. النسخ الاحتياطي

كل نسخة ملف واحد مشفر (AES-256) فيه قاعدة البيانات وصور الأعضاء وصور البطاقات (وهي مشفرة أصلًا بمفتاحها).

**الإعداد مرة واحدة**

1. ثبّت 7-Zip.
2. في `.env` اكتب `BACKUP_PASSWORD="..."`: ٢٠ حرفًا على الأقل، حروف إنجليزية وأرقام ورموز، بدون مسافات وبدون علامة `"`.
3. وصّل القرص الخارجي واكتب مجلدًا عليه: `BACKUP_EXTERNAL_DIR="E:/members-backups"`.
4. جرّب: `npm.cmd run backup`
5. افتح PowerShell بخيار **Run as administrator** لتشغيله يوميًا الساعة ٢ صباحًا (أو عند تشغيل الجهاز إذا كان مغلقًا):

<div dir="ltr">

```powershell
cd C:\asyut-members
powershell -ExecutionPolicy Bypass -File scripts\install-backup-task.ps1
```

</div>

تُحفظ النسخ ٣٠ يومًا في `backups` وعلى القرص الخارجي، ونتيجة كل مرة في `backups\backup-log.txt`.
إذا فشل النسخ أو تأخر أو لم يكن القرص موصلًا يظهر تنبيه لمدير النظام في لوحة التحكم.

> **مهم جدًا — احفظ على ورقة في خزنة، بعيدًا عن القرص الخارجي:**
> `BACKUP_PASSWORD` و`NATIONAL_ID_KEY` و`NATIONAL_ID_HMAC_KEY` و`ID_CARD_IMAGE_KEY`.
> **المفاتيح ليست داخل النسخة.** بدون كلمة المرور لا تُفتح أي نسخة، وبدون المفاتيح لا يمكن قراءة الأرقام القومية وصور البطاقات أبدًا.

**الاختبار الشهري:** `npm.cmd run restore:test` ثم اتبع [docs/RESTORE_TEST.md](docs/RESTORE_TEST.md).

**الاسترجاع الحقيقي** (جهاز جديد أو قاعدة تالفة). الأمر يرفض العمل إذا كانت القاعدة أو مجلدات الصور غير فارغة، فلا يمسح شيئًا:

1. أوقف البرنامج.
2. على جهاز جديد: نفّذ خطوات «٧. التشغيل الفعلي» من ١ إلى ٩، لكن **لا تنفذ الخطوة ٧** (لا مفاتيح جديدة): اكتب المفاتيح القديمة
   وكلمة مرور النسخ القديمة من الورقة في `.env`. **ولا تنفذ الخطوة ١٠** (`setup:production`).
   على نفس الجهاز: غيّر اسم القاعدة التالفة ومجلد الصور ثم أنشئ قاعدة فارغة (🔑 كلمة مرور postgres؛ اكتب اسم قاعدتك مكان `asyut_members`):

<div dir="ltr">

```powershell
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -h localhost -c "ALTER DATABASE asyut_members RENAME TO asyut_members_old"
Rename-Item storage storage-old
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -h localhost -v db=asyut_members -f scripts/db/create-db.sql
```

</div>

3. استرجع النسخة ثم طبّق أي تحديثات على الجداول:

<div dir="ltr">

```powershell
powershell -ExecutionPolicy Bypass -File scripts\restore.ps1 -Real -File "E:\members-backups\members-backup-YYYY-MM-DD_HHmm.7z"
npm.cmd run db:deploy
```

</div>

4. شغّل البرنامج وراجع بعض الأعضاء. بعد التأكد احذف القاعدة والمجلد القديمين.

## ٥. المميزات

- **الأعضاء:** إضافة وتعديل بنفس أقسام الاستمارة الورقية، صورة شخصية، صور البطاقة مشفرة، منع تكرار الرقم القومي وكود الحزب.
- **ملف العضو:** البيانات، الفعاليات، سجل التعديلات، سجل الانتقال بين المراكز، طلبات التصحيح.
- **الطباعة:** استمارة العضوية A4 وكشوف المراكز والقرى.
- **البحث:** بحث سريع وبحث متقدم يفهم اختلافات الكتابة العربية (أحمد / احمد)، وتصفح المراكز والقرى.
- **الفعاليات:** تسجيل الحضور فرديًا أو بلصق أكواد الحزب، وإلغاء الفعالية.
- **لوحة التحكم والتقارير:** أعداد ورسوم بيانية ونسبة اكتمال البيانات.
- **إضافة أعضاء من ملف وتصدير CSV:** معاينة الأخطاء قبل الحفظ.
- **المظهر:** فاتح أو داكن أو حسب الجهاز، من زر في الشريط العلوي، ويُحفظ الاختيار في المتصفح. الطباعة فاتحة دائمًا.
- **الإدارة:** المراكز والقرى والمناصب، الأمانات النوعية (٤٥) وأدوارها، المستخدمون بأربع صلاحيات ونطاق مراكز، سجل العمليات.
- **نسخ احتياطي** يومي مشفر مع اختبار استرجاع.

## ٦. حدود معروفة

- جهاز واحد فقط. استخدامه من أجهزة أخرى يحتاج إلى HTTPS وإعداد لم يُعمل.
- النظام الفعلي يبدأ **بدون قرى**: استورد القائمة الحقيقية من «القرى / الوحدات الحزبية». (في البيانات التجريبية القرى وهمية: «قرية تجريبية ١».)
- البرنامج يبدأ تلقائيًا عند دخول **مستخدم Windows الذي سجّل المهمة** فقط. إذا لم يفتح الموقع، شغّل `npm.cmd start` في نافذة PowerShell لترى السبب.
- إذا كانت مفاتيح التشفير في `.env` ليست مفاتيح قاعدة البيانات، يرفض البرنامج أن يبدأ. هذا مقصود: أرجع المفاتيح المكتوبة على الورقة.
- على جهاز الحزب لا يملك `members_app` صلاحية إنشاء قواعد بيانات، لذلك لا تعمل عليه اختبارات المطورين (`test:integration`). هذا مقصود.
- قاعدة البيانات والصور الشخصية غير مشفرة على القرص نفسه (المشفر: الرقم القومي وصور البطاقات والنسخ الاحتياطية). لذلك BitLocker ضروري.
- «إضافة أعضاء من ملف» تضيف أعضاء جددًا فقط ولا تعدّل الموجودين، ولا تضيف الصور.
- لا يوجد استرجاع ذاتي لكلمة المرور: مدير النظام يعيد تعيينها.
- كلمة مرور النسخ لا تتغير للنسخ القديمة عند تغييرها في `.env`.

## ٧. التشغيل الفعلي (جهاز الحزب)

هذه الخطوات تجهّز نظامًا **فارغًا** للبيانات الحقيقية: بدون أعضاء وهميين، وبمفاتيح وكلمات مرور **جديدة**. نفّذها بالترتيب،
أمرًا واحدًا في كل خطوة، وانتظر حتى ينتهي كل أمر قبل التالي. انسخ الأمر كما هو.

العلامات بجانب الخطوة:

- 🛡️ **مسؤول:** تحتاج نافذة PowerShell مفتوحة بخيار **Run as administrator** (زر الفأرة الأيمن على PowerShell ← Run as administrator).
- 🔑 **كلمة مرور postgres:** سيطلب كلمة مرور المستخدم `postgres` التي اخترتها عند تثبيت PostgreSQL.
- الخطوات بدون علامة: نافذة PowerShell عادية.

> **قبل أن تبدأ:** ثبّت البرامج في «١. البرامج المطلوبة»، ووصّل القرص الخارجي، وجهّز ورقة وقلمًا.
> **لا تنقل أبدًا** من جهاز التجربة إلى جهاز الحزب: ملف `.env`، أو قاعدة البيانات، أو الصور، أو النسخ الاحتياطية.
> لا تلصق أي مفتاح أو كلمة مرور في محادثة أو رسالة.

**قبل الخطوة ١ — على جهاز التطوير: انقل المشروع على القرص الخارجي** (نافذة PowerShell عادية)

المشروع موجود على جهاز التطوير فقط. ننقله في **ملف واحد** (`asyut-members.bundle`) فيه الملفات **المحفوظة في Git فقط**:
لا يدخل فيه ملف `.env` ولا قاعدة البيانات ولا الصور ولا النسخ الاحتياطية. وصّل القرص الخارجي (هنا `E:`؛ غيّره إلى حرف القرص عندك).

- ادخل مجلد المشروع على جهاز التطوير:

<div dir="ltr">

```powershell
cd C:\asyut-members
```

</div>

- تأكد أن كل العمل محفوظ في Git. يجب أن يظهر `nothing to commit, working tree clean` (ما لم يُحفظ لن يُنقل):

<div dir="ltr">

```powershell
git status
```

</div>

- اصنع ملف النقل على القرص الخارجي:

<div dir="ltr">

```powershell
git bundle create E:\asyut-members.bundle HEAD main
```

</div>

- افحص الملف. يجب أن يظهر في آخره `is okay`:

<div dir="ltr">

```powershell
git bundle verify E:\asyut-members.bundle
```

</div>

   افصل القرص ووصّله بجهاز الحزب.

**أ. المشروع في مجلد جديد** (على جهاز الحزب، نافذة PowerShell عادية)

1. انسخ المشروع من ملف النقل إلى مجلد جديد فارغ:

<div dir="ltr">

```powershell
git clone E:\asyut-members.bundle C:\asyut-members
```

</div>

2. ادخل المجلد (اكتب هذا الأمر أولًا في **كل** نافذة PowerShell جديدة تفتحها في هذه الخطوات):

<div dir="ltr">

```powershell
cd C:\asyut-members
```

</div>

3. نزّل المكتبات (يحتاج إنترنت، عدة دقائق):

<div dir="ltr">

```powershell
npm.cmd ci
```

</div>

**ب. قاعدة البيانات**

اختر **اسمًا جديدًا** للقاعدة: حروف إنجليزية صغيرة وأرقام و`_` فقط، مثل `asyut_members`. **ليس** `members_db` (هذا اسم التجربة).
في الأوامر التالية اكتب اسمك مكان `asyut_members`.

4. 🔑 أنشئ القاعدة وقاعدة اختبار الاسترجاع:

<div dir="ltr">

```powershell
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -h localhost -v db=asyut_members -f scripts/db/create-db.sql
```

</div>

   يجب أن يظهر: `members_app may NOT create databases (production).` ثم `Done.`
   ⚠️ **لا تضف `-v dev=1` هنا أبدًا.** هذا الخيار لأجهزة المطورين فقط.

5. 🔑 اختر كلمة مرور **جديدة** لمستخدم البرنامج `members_app`. يطلبها مرتين، ثم كلمة مرور `postgres` (الكتابة لا تظهر):

<div dir="ltr">

```powershell
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -h localhost -c "\password members_app"
```

</div>

**ج. ملف الإعدادات `.env`**

6. انسخ الملف النموذجي:

<div dir="ltr">

```powershell
Copy-Item .env.example .env
```

</div>

7. اصنع مفاتيح التشفير الثلاثة الجديدة (تُكتب في الملف ولا تظهر على الشاشة):

<div dir="ltr">

```powershell
npm.cmd run keys -- --write
```

</div>

8. افتح الملف:

<div dir="ltr">

```powershell
notepad .env
```

</div>

   في Notepad غيّر هذه السطور فقط، ثم احفظ (`Ctrl + S`) وأغلق:

   - `DATABASE_URL`: ضع كلمة مرور `members_app` الجديدة مكان `CHANGE_ME`، واسم قاعدتك مكان `members_db`.
     إذا كان في كلمة المرور رمز من `@ : / ? # % &` فاكتبه مشفرًا (`@` تصبح `%40`، و`%` تصبح `%25`).
   - `TEST_DATABASE_URL=""`: اتركه **فارغًا**.
   - `SEED_ADMIN_PASSWORD=""` و`SEED_DEMO_PASSWORD=""`: اتركهما **فارغين**.
   - `BACKUP_PASSWORD="..."`: **اكتبها بنفسك** هنا: ٢٠ حرفًا على الأقل، حروف إنجليزية وأرقام ورموز، بدون مسافات وبدون `"`.
   - `BACKUP_EXTERNAL_DIR="E:/members-backups"`: مجلد على **القرص الخارجي** (غيّر `E` إلى حرف القرص عندك).
   - أضف في آخر الملف سطرًا جديدًا: `NODE_ENV="production"`
   - لا تغيّر سطور المفاتيح `NATIONAL_ID_KEY` و`NATIONAL_ID_HMAC_KEY` و`ID_CARD_IMAGE_KEY`.

**د. تجهيز البرنامج**

9. اصنع نسخة التشغيل (عدة دقائق):

<div dir="ltr">

```powershell
npm.cmd run build
```

</div>

10. جهّز النظام الفارغ وأنشئ حساب مدير النظام. اختر اسم مستخدم بالإنجليزية مكان `office.head` (ليس `admin`).
    يطلب كلمة مرور مدير النظام مرتين (١٠ أحرف على الأقل، حروف وأرقام إنجليزية؛ الكتابة لا تظهر):

<div dir="ltr">

```powershell
npm.cmd run setup:production -- office.head
```

</div>

   يجب أن يظهر `Production setup finished` وأعداد: `centers 13` و`secretariats 45` و`users 1` و`members 0`.
   إذا ظهر `Setup stopped` فالسطر نفسه يقول السبب، ولم يُحفظ شيء.

**هـ. التشغيل التلقائي والحماية** — افتح نافذة PowerShell **جديدة** بخيار **Run as administrator**، ثم نفّذ الخطوة ٢ (`cd`) فيها أولًا.

11. 🛡️ النسخة الاحتياطية اليومية (الساعة ٢ صباحًا، أو عند تشغيل الجهاز إذا كان مغلقًا):

<div dir="ltr">

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-backup-task.ps1
```

</div>

12. 🛡️ تشغيل البرنامج تلقائيًا عند الدخول إلى Windows:

<div dir="ltr">

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-app-task.ps1
```

</div>

13. 🛡️ منع حسابات Windows الأخرى من قراءة مجلد المشروع:

<div dir="ltr">

```powershell
icacls C:\asyut-members /inheritance:r /grant:r "${env:USERNAME}:(OI)(CI)F" "*S-1-5-18:(OI)(CI)F" "*S-1-5-32-544:(OI)(CI)F"
```

</div>

14. 🛡️ شغّل البرنامج الآن (بعد ذلك يبدأ وحده عند كل دخول):

<div dir="ltr">

```powershell
Start-ScheduledTask -TaskName 'Asyut Members - app'
```

</div>

   افتح <http://localhost:3000> وادخل باسم المستخدم من الخطوة ١٠. سيطلب تغيير كلمة المرور فورًا.
   أغلق نافذة المسؤول، وارجع إلى نافذة PowerShell العادية.

**و. الفحص والنسخة الأولى** (نافذة PowerShell عادية)

15. افحص الجهاز كله:

<div dir="ltr">

```powershell
npm.cmd run check:production
```

</div>

   يجب أن يكون آخر سطر `ALL CHECKS PASSED`. كل سطر `FAIL` يقول ما الناقص؛ أصلحه ثم أعد هذه الخطوة. لا يعرض الفحص أي كلمة مرور أو مفتاح.

16. اعمل أول نسخة احتياطية:

<div dir="ltr">

```powershell
npm.cmd run backup
```

</div>

17. اختبر استرجاعها:

<div dir="ltr">

```powershell
npm.cmd run restore:test
```

</div>

   يجب أن يظهر `OK    key check` ثم `RESTORE TEST PASSED`. هذا يثبت أن المفاتيح وكلمة مرور النسخ صحيحة، حتى والنظام فارغ.
   سجّل النتيجة في [docs/RESTORE_TEST.md](docs/RESTORE_TEST.md).

18. افتح `.env` (`notepad .env`) وانسخ **بخط اليد** على ورقة هذه القيم الأربع، ثم ضع الورقة في خزنة بعيدًا عن القرص الخارجي:
    `BACKUP_PASSWORD` و`NATIONAL_ID_KEY` و`NATIONAL_ID_HMAC_KEY` و`ID_CARD_IMAGE_KEY`. لا تصوّرها ولا ترسلها.
    بدونها لا تُفتح النسخ الاحتياطية ولا تُقرأ الأرقام القومية وصور البطاقات أبدًا. **لا تغيّر المفاتيح بعد إدخال أول عضو.**

19. **فقط بعد ذلك**، وبعد إنهاء قائمة «٨. قبل البيانات الحقيقية»، تبدأ البيانات الحقيقية.

**تحديث البرنامج لاحقًا** (نسخة جديدة من جهاز التطوير)

على جهاز التطوير: نفّذ نفس خطوات «قبل الخطوة ١» (`git status` ثم `git bundle create` ثم `git bundle verify`). الملف الجديد يحل محل القديم على القرص.
ثم على جهاز الحزب، بعد توصيل القرص، أمرًا واحدًا في كل خطوة (ابدأ بالخطوة ٢: `cd C:\asyut-members`):

- اعمل نسخة احتياطية قبل أي تحديث:

<div dir="ltr">

```powershell
npm.cmd run backup
```

</div>

- 🛡️ أوقف البرنامج (في نافذة **Run as administrator**، بعد `cd C:\asyut-members`):

<div dir="ltr">

```powershell
Stop-ScheduledTask -TaskName 'Asyut Members - app'
```

</div>

- في النافذة العادية: خذ التحديث من الملف:

<div dir="ltr">

```powershell
git pull E:\asyut-members.bundle main
```

</div>

- حدّث المكتبات:

<div dir="ltr">

```powershell
npm.cmd ci
```

</div>

- طبّق تغييرات الجداول إن وُجدت:

<div dir="ltr">

```powershell
npm.cmd run db:deploy
```

</div>

- اصنع نسخة التشغيل الجديدة:

<div dir="ltr">

```powershell
npm.cmd run build
```

</div>

- 🛡️ شغّل البرنامج من جديد (نافذة المسؤول):

<div dir="ltr">

```powershell
Start-ScheduledTask -TaskName 'Asyut Members - app'
```

</div>

- افحص الجهاز. يجب أن يكون آخر سطر `ALL CHECKS PASSED`:

<div dir="ltr">

```powershell
npm.cmd run check:production
```

</div>

   التحديث لا يغيّر `.env` ولا المفاتيح ولا البيانات. إذا ظهر خطأ في أي خطوة فلا تكمل، وأبلغ المسؤول عن النظام (النسخة الاحتياطية من أول خطوة موجودة).

> **البروفة على جهاز التطوير (بدون بيانات حقيقية):** نفس الخطوات في مجلد آخر (مثل `C:\asyut-rehearsal`) وباسم قاعدة آخر
> (مثل `asyut_rehearsal`)، مع هذه الفروق، لأن الجهاز مشترك مع التطوير:
> - على نفس الجهاز لا حاجة للقرص: اصنع ملف النقل في أي مجلد (مثل `C:\asyut-members.bundle`)، واكتب `C:\asyut-rehearsal` مكان `C:\asyut-members` في الخطوتين ١ و٢.
> - **تخطَّ الخطوة ٥**: `members_app` مشترك، وتغيير كلمة مروره يوقف نسخة التطوير. استخدم كلمة مروره الحالية في `DATABASE_URL`.
> - الخطوة ٤ تسحب من `members_app` صلاحية إنشاء القواعد. بعد البروفة أعدها للتطوير (🔑، **للتطوير فقط**):
>   `& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -h localhost -v db=members_db -v dev=1 -f scripts/db/create-db.sql`
> - الخطوتان ١١ و١٢ تستبدلان مهمتي التطوير (نفس الاسم). أوقف `npm run dev` قبل الخطوة ١٤ (نفس المنفذ 3000).
>   بعد البروفة أعد تسجيل مهمة النسخ من مجلد التطوير، واحذف مهمة البرنامج (🛡️): `powershell -ExecutionPolicy Bypass -File scripts\install-app-task.ps1 -Remove`
> - تخطَّ الخطوة ١٣ (مجلد البروفة فقط، لا يضر لكن لا حاجة له)، والخطوة ١٨ (مفاتيح البروفة لا تُستخدم بعدها). احذف مجلد البروفة وقاعدتيها بعد الانتهاء.

## ٨. قبل البيانات الحقيقية

- [ ] موافقة الحزب والمراجعة القانونية، ومنها أن الإقرار الموقع يشمل الاحتفاظ بصورة البطاقة.
- [ ] تنفيذ «٧. التشغيل الفعلي» كاملًا على جهاز الحزب: `ALL CHECKS PASSED` و`RESTORE TEST PASSED`، بمفاتيح وكلمات مرور **جديدة** لم تُستخدم في التجربة.
- [ ] تشغيل BitLocker على قرص الجهاز، وحساب Windows بكلمة مرور لمستخدم واحد، وقفل الشاشة تلقائيًا. الخطوات والتحقق: [docs/WINDOWS_CHECKLIST.md](docs/WINDOWS_CHECKLIST.md).
- [ ] منع حسابات Windows الأخرى من قراءة مجلد المشروع (الخطوة ١٣).
- [ ] نسخة احتياطية يومية تعمل، واختبار استرجاع ناجح، والقيم الأربع على ورقة في خزنة.
- [ ] مراجعة [docs/SECURITY_CHECKLIST.md](docs/SECURITY_CHECKLIST.md).

## ٩. مشاكل شائعة

| المشكلة | الحل |
|---|---|
| `running scripts is disabled` مع `npm` | اكتب `npm.cmd` بدل `npm` كما في الأوامر أعلاه |
| `Can't reach database server` | افتح «Services» في Windows وشغّل `postgresql-x64-16` |
| `Authentication failed` | كلمة المرور في `DATABASE_URL` خطأ، أو بها رمز يحتاج إلى تشفير |
| `EPERM` مع `prisma generate` أو `npm ci` | أوقف البرنامج (`Ctrl + C`) ثم أعد المحاولة |
| `port 3000 is in use` | البرنامج يعمل بالفعل في نافذة أخرى، أو بدأ تلقائيًا من مهمة Windows |
| الموقع لا يفتح بعد الدخول إلى Windows | شغّل `npm.cmd start` في نافذة PowerShell واقرأ الرسالة. `key check FAILED` تعني أن المفاتيح في `.env` ليست مفاتيح القاعدة: أرجع المفاتيح المكتوبة على الورقة |

</div>

---

<a id="english"></a>

## English

### What is it?

An internal system for one office PC (Windows): register the party's members in Asyut governorate, search them, print their
forms and follow activities. The interface is fully Arabic. It uses no outside service while running.

> **Warning:** for now this is for testing with **fake data only**. No real data before the party's approval and the legal review
> (Personal Data Protection Law 151 of 2020), and before "7. Production setup" and "8. Before real data" below are done.

### 1. Requirements

| Program | Version | Note |
|---|---|---|
| Windows | 10 or 11 | |
| [Node.js](https://nodejs.org) | 22 LTS or newer | includes `npm` |
| [PostgreSQL](https://www.postgresql.org/download/windows/) | 16 | keep the password you choose for `postgres` |
| [Git](https://git-scm.com) | any recent | to get the project |
| [7-Zip](https://www.7-zip.org) | 64-bit | encrypted backups |
| Google Chrome | recent | automatic tests only |

### 2. Setup

All commands in **PowerShell**, in the project folder. The internet is needed only to install and for `build` (packages and the font), not to run.

**a. Get the project and its packages.** The project is not online: clone it from the transfer file (`git bundle`, see "Before step 1" in "7. Production setup"):

```powershell
git clone E:\asyut-members.bundle C:\asyut-members
cd C:\asyut-members
npm.cmd ci
```

> This section is for a **test and development** PC with fake data. For the party's PC follow "7. Production setup".

**b. Create the database.** It asks for the `postgres` password. `-v dev=1` is **for development only** (it lets `members_app`
create databases for the tests); never use it on the party's PC:

```powershell
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -h localhost -v db=members_db -v dev=1 -f scripts/db/create-db.sql
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -h localhost -c "\password members_app"
```

The second command asks twice for a **new** password for the app's user `members_app`, and for the `postgres` password.
(Nothing shows while you type.)

**c. The settings file `.env`**

```powershell
Copy-Item .env.example .env
npm.cmd run keys -- --write
notepad .env
```

The second command writes the three encryption keys. In Notepad fill in:

- `DATABASE_URL`: the `members_app` password in place of `CHANGE_ME`. Write any of `@ : / ? # % &` URL-encoded (`@` becomes `%40`).
- `TEST_DATABASE_URL`: the same password (for the tests).
- `SEED_ADMIN_PASSWORD` and `SEED_DEMO_PASSWORD`: at least 10 characters, letters and digits.
- `BACKUP_PASSWORD` and `BACKUP_EXTERNAL_DIR`: see Backup.

Never put `.env` in Git or send it to anyone.

**d. Tables and fake data**

```powershell
npm.cmd run db:deploy
npm.cmd run db:seed
```

The second command adds 5,000 fake members, 60 activities and four accounts. It runs only on an empty database.

**e. Run**

```powershell
npm.cmd run build
npm.cmd start
```

Open <http://localhost:3000>. Stop with `Ctrl + C`. (For development, use `npm.cmd run dev` instead of both.)
The app answers on **this PC only**, not to other devices on the network.

### 3. Demo accounts

| User | Role | Sees | Password |
|---|---|---|---|
| `admin` | Super Admin | everything | `SEED_ADMIN_PASSWORD` |
| `org` | Org Admin | all centers, may export | `SEED_DEMO_PASSWORD` |
| `entry` | Data Entry | ديروط | `SEED_DEMO_PASSWORD` |
| `viewer` | Read Only | منفلوط, no phones | `SEED_DEMO_PASSWORD` |

Five wrong passwords lock an account for 15 minutes.

### 4. Backup

Each backup is one encrypted file (AES-256) with the database, the photos and the ID card images (already encrypted with their own key).

**Set up once**

1. Install 7-Zip.
2. In `.env` set `BACKUP_PASSWORD="..."`: at least 20 English letters, digits and symbols, no spaces, no `"`.
3. Connect the external drive and name a folder on it: `BACKUP_EXTERNAL_DIR="E:/members-backups"`.
4. Try it: `npm.cmd run backup`
5. To run it every day at 02:00 (or at the next start if the PC was off), open PowerShell with **Run as administrator**:

```powershell
cd C:\asyut-members
powershell -ExecutionPolicy Bypass -File scripts\install-backup-task.ps1
```

Backups are kept 30 days in `backups` and on the external drive; each result is in `backups\backup-log.txt`. The Super Admin's
dashboard shows a warning when a backup failed, is late, or did not reach the external drive.

> **Very important — keep on paper in a safe, away from the external drive:**
> `BACKUP_PASSWORD`, `NATIONAL_ID_KEY`, `NATIONAL_ID_HMAC_KEY`, `ID_CARD_IMAGE_KEY`.
> **The keys are not in the backup.** Without the password no backup opens; without the keys the national IDs and card images
> can never be read again.

**Monthly test:** `npm.cmd run restore:test`, then follow [docs/RESTORE_TEST.md](docs/RESTORE_TEST.md).

**Real restore** (new PC or damaged database). The command refuses when the database or the image folders are not empty, so it never
erases anything:

1. Stop the app.
2. New PC: do steps 1 to 9 of "7. Production setup", but **skip step 7** (no new keys): write the old keys and the old backup
   password from the paper into `.env`. **Skip step 10** (`setup:production`).
   Same PC: rename the damaged database and the image folder, then make an empty database (🔑 postgres password; your database
   name in place of `asyut_members`):

```powershell
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -h localhost -c "ALTER DATABASE asyut_members RENAME TO asyut_members_old"
Rename-Item storage storage-old
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -h localhost -v db=asyut_members -f scripts/db/create-db.sql
```

3. Restore, then apply any newer table changes:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\restore.ps1 -Real -File "E:\members-backups\members-backup-YYYY-MM-DD_HHmm.7z"
npm.cmd run db:deploy
```

4. Start the app and look at some members. When you are sure, delete the old database and folder.

### 5. Features

- **Members:** add and edit in the order of the paper form, photo, encrypted ID card images, no duplicate national ID or party code.
- **Member file:** data, activities, change log, moves between centers, correction requests.
- **Print:** A4 membership form, lists per center and village.
- **Search:** quick and advanced, with Arabic spelling variants (أحمد / احمد); browse by center and village.
- **Activities:** attendance one by one or by pasting party codes; cancelling an activity.
- **Dashboard and reports:** counts, charts, data completeness.
- **Adding members from a file («إضافة أعضاء من ملف») and CSV export:** errors shown before anything is saved.
- **Administration:** centers, villages, positions, the 45 secretariats (الأمانات النوعية) and their roles; users with four roles and a center scope; audit log.
- **Backup:** daily, encrypted, with a restore test.

### 6. Known limitations

- One PC only. Use from other devices needs HTTPS and a setup that is not done.
- The production system starts **without villages**: import the real list in «القرى / الوحدات الحزبية». (In the demo data they are fake: «قرية تجريبية ١».)
- The app starts by itself only when **the Windows user who registered the task** logs on. If the site does not open, run `npm.cmd start` in a PowerShell window to see why.
- When the encryption keys in `.env` are not the database's keys, the app refuses to start. On purpose: put back the keys written on paper.
- On the party's PC `members_app` may not create databases, so the developer tests (`test:integration`) don't run there. On purpose.
- The database and the photos are not encrypted on the disk itself (encrypted: national IDs, card images, backups), so BitLocker is necessary.
- «إضافة أعضاء من ملف» only adds members; it never updates one, and it takes no images.
- No self-service password reset: the Super Admin resets it.
- Changing the backup password in `.env` does not change older backups: they open with the old one.

### 7. Production setup (the party's PC)

These steps prepare an **empty** system for real data: no fake members, **new** keys and passwords. Follow them in order, one
command per step, and wait for each command to finish. Copy each command exactly.

Marks next to a step:

- 🛡️ **Administrator:** needs a PowerShell window opened with **Run as administrator** (right-click PowerShell → Run as administrator).
- 🔑 **postgres password:** asks for the password of the `postgres` user, chosen when PostgreSQL was installed.
- No mark: a normal PowerShell window.

> **Before you start:** install the programs of "1. Requirements", connect the external drive, have paper and a pen ready.
> **Never copy** from the test PC to the party's PC: the `.env` file, the database, the images or the backups.
> Never paste a key or a password into a chat or a message.

**Before step 1 — on the development PC: bring the project over on the external drive** (normal PowerShell window)

The project exists only on the development PC. It travels as **one file** (`asyut-members.bundle`) holding **only what is
committed in Git**: never the `.env` file, the database, the images or the backups. Connect the external drive (here `E:`;
change it to its letter).

- Go into the project folder on the development PC:

```powershell
cd C:\asyut-members
```

- Make sure all work is committed. It must say `nothing to commit, working tree clean` (anything not committed is not brought over):

```powershell
git status
```

- Make the transfer file on the external drive:

```powershell
git bundle create E:\asyut-members.bundle HEAD main
```

- Check the file. The end of the output must say `is okay`:

```powershell
git bundle verify E:\asyut-members.bundle
```

   Unplug the drive and connect it to the party's PC.

**a. The project in a new folder** (on the party's PC, normal PowerShell window)

1. Copy the project from the transfer file into a new, empty folder:

```powershell
git clone E:\asyut-members.bundle C:\asyut-members
```

2. Go into the folder (type this first in **every** new PowerShell window you open during these steps):

```powershell
cd C:\asyut-members
```

3. Install the packages (needs the internet, a few minutes):

```powershell
npm.cmd ci
```

**b. The database**

Choose a **new** database name: lower-case English letters, digits and `_` only, e.g. `asyut_members`. **Not** `members_db`
(that is the test name). In the commands below, write your name in place of `asyut_members`.

4. 🔑 Create the database and the restore-test database:

```powershell
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -h localhost -v db=asyut_members -f scripts/db/create-db.sql
```

   It must print `members_app may NOT create databases (production).` and then `Done.`
   ⚠️ **Never add `-v dev=1` here.** That option is for developer PCs only.

5. 🔑 Choose a **new** password for the app's user `members_app`. It asks for it twice, then for the `postgres` password (nothing shows while you type):

```powershell
& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -h localhost -c "\password members_app"
```

**c. The settings file `.env`**

6. Copy the example file:

```powershell
Copy-Item .env.example .env
```

7. Make the three new encryption keys (written into the file, never shown):

```powershell
npm.cmd run keys -- --write
```

8. Open the file:

```powershell
notepad .env
```

   In Notepad change only these lines, then save (`Ctrl + S`) and close:

   - `DATABASE_URL`: the new `members_app` password in place of `CHANGE_ME`, and your database name in place of `members_db`.
     Write any of `@ : / ? # % &` in the password URL-encoded (`@` becomes `%40`, `%` becomes `%25`).
   - `TEST_DATABASE_URL=""`: leave it **empty**.
   - `SEED_ADMIN_PASSWORD=""` and `SEED_DEMO_PASSWORD=""`: leave them **empty**.
   - `BACKUP_PASSWORD="..."`: **type it yourself** here: at least 20 English letters, digits and symbols, no spaces, no `"`.
   - `BACKUP_EXTERNAL_DIR="E:/members-backups"`: a folder on the **external drive** (change `E` to its letter).
   - Add a new line at the end: `NODE_ENV="production"`
   - Do not change the key lines `NATIONAL_ID_KEY`, `NATIONAL_ID_HMAC_KEY` and `ID_CARD_IMAGE_KEY`.

**d. Prepare the app**

9. Build the app (a few minutes):

```powershell
npm.cmd run build
```

10. Prepare the empty system and the Super Admin account. Choose an English username in place of `office.head` (not `admin`).
    It asks for the Super Admin password twice (at least 10 characters, letters and English digits; nothing shows):

```powershell
npm.cmd run setup:production -- office.head
```

   It must print `Production setup finished` with `centers 13`, `secretariats 45`, `users 1`, `members 0`.
   `Setup stopped` means the same line says why, and nothing was saved.

**e. Automatic start and protection** — open a **new** PowerShell window with **Run as administrator**, and run step 2 (`cd`) in it first.

11. 🛡️ The daily backup (02:00, or at the next start if the PC was off):

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-backup-task.ps1
```

12. 🛡️ Start the app automatically when you log on to Windows:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-app-task.ps1
```

13. 🛡️ Keep other Windows accounts out of the project folder:

```powershell
icacls C:\asyut-members /inheritance:r /grant:r "${env:USERNAME}:(OI)(CI)F" "*S-1-5-18:(OI)(CI)F" "*S-1-5-32-544:(OI)(CI)F"
```

14. 🛡️ Start the app now (afterwards it starts by itself at every logon):

```powershell
Start-ScheduledTask -TaskName 'Asyut Members - app'
```

   Open <http://localhost:3000> and log in with the username of step 10. It asks for a new password at once.
   Close the administrator window and go back to the normal PowerShell window.

**f. Check and first backup** (normal PowerShell window)

15. Check the whole PC:

```powershell
npm.cmd run check:production
```

   The last line must be `ALL CHECKS PASSED`. Each `FAIL` line says what is missing; fix it and repeat this step. It never shows a password or key.

16. Make the first backup:

```powershell
npm.cmd run backup
```

17. Test restoring it:

```powershell
npm.cmd run restore:test
```

   It must show `OK    key check` and then `RESTORE TEST PASSED`. This proves the keys and the backup password, even on an empty
   system. Write the result in [docs/RESTORE_TEST.md](docs/RESTORE_TEST.md).

18. Open `.env` (`notepad .env`) and copy **by hand** onto paper these four values, then put the paper in a safe, away from the
    external drive: `BACKUP_PASSWORD`, `NATIONAL_ID_KEY`, `NATIONAL_ID_HMAC_KEY`, `ID_CARD_IMAGE_KEY`. No photo, never send them.
    Without them no backup opens and the national IDs and card images can never be read. **Never change the keys after the first member.**

19. **Only then**, and after the list "8. Before real data", real data may start.

**Updating the app later** (a new version from the development PC)

On the development PC: do the same steps as "Before step 1" (`git status`, then `git bundle create`, then `git bundle verify`).
The new file replaces the old one on the drive. Then on the party's PC, with the drive connected, one command per step (start
with step 2: `cd C:\asyut-members`):

- Make a backup before any update:

```powershell
npm.cmd run backup
```

- 🛡️ Stop the app (in a **Run as administrator** window, after `cd C:\asyut-members`):

```powershell
Stop-ScheduledTask -TaskName 'Asyut Members - app'
```

- In the normal window: take the update from the file:

```powershell
git pull E:\asyut-members.bundle main
```

- Update the packages:

```powershell
npm.cmd ci
```

- Apply any table changes:

```powershell
npm.cmd run db:deploy
```

- Build the new version:

```powershell
npm.cmd run build
```

- 🛡️ Start the app again (administrator window):

```powershell
Start-ScheduledTask -TaskName 'Asyut Members - app'
```

- Check the PC. The last line must be `ALL CHECKS PASSED`:

```powershell
npm.cmd run check:production
```

   An update never changes `.env`, the keys or the data. If any step shows an error, stop and tell whoever maintains the system
   (the backup of the first step is there).

> **Rehearsal on the development PC (no real data):** the same steps in another folder (e.g. `C:\asyut-rehearsal`) with another
> database name (e.g. `asyut_rehearsal`), with these differences, because the PC is shared with development:
> - On the same PC no drive is needed: make the transfer file in any folder (e.g. `C:\asyut-members.bundle`), and write `C:\asyut-rehearsal` in place of `C:\asyut-members` in steps 1 and 2.
> - **Skip step 5**: `members_app` is shared; a new password would stop the development copy. Use its current password in `DATABASE_URL`.
> - Step 4 takes the right to create databases away from `members_app`. Afterwards give it back for development (🔑, **development only**):
>   `& "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -h localhost -v db=members_db -v dev=1 -f scripts/db/create-db.sql`
> - Steps 11 and 12 replace the development tasks (same names). Stop `npm run dev` before step 14 (same port 3000).
>   Afterwards register the backup task again from the development folder, and remove the app task (🛡️): `powershell -ExecutionPolicy Bypass -File scripts\install-app-task.ps1 -Remove`
> - Skip step 13 (harmless, but not needed for a rehearsal folder) and step 18 (the rehearsal keys are not used afterwards). Delete the rehearsal folder and its two databases when done.

### 8. Before real data

- [ ] The party's approval and the legal review, including that the signed consent covers keeping a copy of the ID card.
- [ ] "7. Production setup" done in full on the party's PC: `ALL CHECKS PASSED` and `RESTORE TEST PASSED`, with **new** keys and passwords never used for testing.
- [ ] BitLocker on the PC's disk, one Windows account with a password, automatic screen lock. Steps and checks: [docs/WINDOWS_CHECKLIST.md](docs/WINDOWS_CHECKLIST.md).
- [ ] Other Windows accounts kept out of the project folder (step 13).
- [ ] The daily backup works, a restore test passed, and the four values are on paper in a safe.
- [ ] [docs/SECURITY_CHECKLIST.md](docs/SECURITY_CHECKLIST.md) reviewed.

### 9. Common problems

| Problem | Solution |
|---|---|
| `running scripts is disabled` with `npm` | type `npm.cmd` as in the commands above |
| `Can't reach database server` | open Windows "Services" and start `postgresql-x64-16` |
| `Authentication failed` | wrong password in `DATABASE_URL`, or a symbol that must be URL-encoded |
| `EPERM` with `prisma generate` or `npm ci` | stop the app (`Ctrl + C`) and try again |
| `port 3000 is in use` | the app already runs in another window, or was started by its Windows task |
| The site does not open after logging on to Windows | run `npm.cmd start` in a PowerShell window and read the message. `key check FAILED` means the keys in `.env` are not the database's keys: put back the keys written on paper |

### 10. For developers

Specification: [SPEC.md](SPEC.md) · design: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

```powershell
npm.cmd run typecheck ; npm.cmd run lint ; npm.cmd test
npm.cmd run test:integration      # uses members_test only, created by itself
npm.cmd run test:backup           # real backup and restore, in temporary folders
npm.cmd run test:production       # setup, key check, check:production, empty-system restore (needs a build; own scratch databases)
npm.cmd run test:perf             # every query under 300 ms
```

Browser tests need the seeded database, Chrome and the running production build (`npm.cmd run build`, `npm.cmd start`):
`test:e2e`, `test:e2e:pages`, `test:e2e:members`, `test:e2e:search`, `test:e2e:activities`, `test:e2e:dashboard`,
`test:e2e:import`, `test:e2e:formation`, `test:e2e:theme`, `test:print`. `test:e2e:pages` also opens every page in
dark mode (390px and desktop) and measures the text contrast.
Fake sample files for the imports: `docs/samples/import-test.csv` (members) and `docs/samples/formation-test.csv` (a formation
sheet; import the members file first).
