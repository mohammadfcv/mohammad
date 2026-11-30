-- مستخدم قراءة فقط لبرنامج المزامنة. شغّلو مرة وحدة من SQL Server Management Studio بحساب مدير.
-- غيّر كلمة السر، وكرّر قسم "USE" لكل قاعدة بيقرأ منها البرنامج (مثلاً Data2024 و AmnDbMat).
-- هالمستخدم بيقدر يقرأ بس، ما بيقدر يعدّل أو يحذف أي شي بقواعد الأمين.

USE [master];
CREATE LOGIN [ameen_sync] WITH PASSWORD = N'Strong_Password_Here_123!', CHECK_POLICY = ON, DEFAULT_DATABASE = [Data2024];
GO

USE [Data2024];
CREATE USER [ameen_sync] FOR LOGIN [ameen_sync];
EXEC sp_addrolemember N'db_datareader', N'ameen_sync';
EXEC sp_addrolemember N'db_denydatawriter', N'ameen_sync';
GO

-- إذا المواد بقاعدة منفصلة:
USE [AmnDbMat];
CREATE USER [ameen_sync] FOR LOGIN [ameen_sync];
EXEC sp_addrolemember N'db_datareader', N'ameen_sync';
EXEC sp_addrolemember N'db_denydatawriter', N'ameen_sync';
GO
