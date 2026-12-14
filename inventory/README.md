# جرد المحل

تطبيق ويب (PWA) لجرد المحلات: الموظف يمسح الباركود ويكتب العدد، والبيانات تنحفظ على Cloudflare D1
وتنعرض بغوغل شيت عبر `=IMPORTDATA(...)` من لوحة الإدارة.

- `public/` واجهة الموظف (`index.html`) ولوحة الإدارة (`admin.html`)
- `src/api.js` واجهة API
- `schema.sql` جداول قاعدة البيانات

النشر: `node build.js && npx wrangler deploy`
