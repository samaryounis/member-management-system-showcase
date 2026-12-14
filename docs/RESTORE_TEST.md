# اختبار الاسترجاع الشهري — Monthly restore test

A backup that was never restored is only a hope. Do this once a month; it takes about 5 minutes and never touches the live data.

<div dir="rtl">

## الخطوات

1. وصّل القرص الخارجي.
2. افتح PowerShell في مجلد المشروع.
3. اختبر آخر نسخة على القرص الخارجي (اكتب اسم آخر ملف):

<div dir="ltr">

```powershell
cd C:\asyut-members
powershell -ExecutionPolicy Bypass -File scripts\restore.ps1 -File "E:\members-backups\members-backup-YYYY-MM-DD_HHmm.7z"
```

</div>

4. انتظر آخر سطر: `RESTORE TEST PASSED`.
5. راجع أن سطر `key check` يبدأ بـ`OK`: المفاتيح في `.env` هي مفاتيح هذه النسخة.
6. قارن الأعداد: `members` و`activities` و`attendance` و`users` قريبة من الأعداد الحالية المكتوبة بجانبها (الفرق هو ما أُضيف بعد النسخة).
7. راجع أن سطر `ID card images` يقول كم صورة فُتحت. إذا قال إنه لا يوجد عضو له صورة بطاقة، فسطر `key check` هو الذي يثبت مفتاح الصور.
8. تأكد أن ورقة المفاتيح وكلمة مرور النسخ ما زالت في الخزنة، وأنها تطابق `.env`.
9. سجّل النتيجة في الجدول.

إذا ظهر `RESTORE FAILED`: لا تحذف أي نسخة قديمة، اعمل نسخة جديدة (`npm.cmd run backup`) واختبرها، وأبلغ المسؤول عن النظام.

</div>

## Steps

1. Connect the external drive and open PowerShell in the project folder.
2. Run the command above with the newest file on the external drive. (`npm.cmd run restore:test` tests the newest one in `backups`.)
3. Wait for the last line: `RESTORE TEST PASSED`.
4. Check that the `key check` line starts with `OK`: the keys in `.env` are this backup's keys.
5. Compare the counts with the live ones printed next to them; the difference is what was added after the backup.
6. Read the `ID card images` line. When no member in the backup has a card image, the `key check` line is what proves the image key.
7. Check that the paper with the keys and the backup password is still in the safe and matches `.env`.
8. Write the result in the table.

What the script does: opens the backup in a private temporary folder, restores it into the separate test database
`<name>_restore_test` (`<name>` = the database of `DATABASE_URL`; made once by `scripts/db/create-db.sql`), opens the key check,
decrypts 5 random national IDs and up to 20 card images in memory, checks that every image file named in the database is there, then
**empties** the test database (it is never created or dropped by the script) and deletes the temporary files. `-Keep` keeps the
restored data for looking; it holds **all member data**, so run the test again without `-Keep` afterwards.

On `RESTORE FAILED`: delete no old backup, make a new one (`npm.cmd run backup`), test it, and tell whoever maintains the system.

## السجل — Record

| التاريخ / Date | ملف النسخة / Backup file | النتيجة / Result | من / Who |
|---|---|---|---|
| | | | |
| | | | |
| | | | |
