-- مستخدم قراءة فقط لبرنامج المزامنة. شغّلو مرة وحدة من SQL Server Management Studio بحساب sa.
-- غيّر اسم القاعدة وكلمة السر قبل التشغيل.
-- هالمستخدم بيقدر يقرأ بس، ما بيقدر يعدّل أو يحذف أي شي بقاعدة الأمين.

USE [master];
CREATE LOGIN [ameen_sync] WITH PASSWORD = N'Strong_Password_Here_123!', CHECK_POLICY = ON, DEFAULT_DATABASE = [AmeenDB];
GO

USE [AmeenDB];
CREATE USER [ameen_sync] FOR LOGIN [ameen_sync];
EXEC sp_addrolemember N'db_datareader', N'ameen_sync';
-- منع أي كتابة حتى لو انضاف لأدوار تانية بالغلط
EXEC sp_addrolemember N'db_denydatawriter', N'ameen_sync';
GO
