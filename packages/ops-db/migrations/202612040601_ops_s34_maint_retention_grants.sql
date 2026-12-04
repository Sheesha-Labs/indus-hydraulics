-- S34-T06 · what the weekly retention purge (ops.retention.purge) may do as ops_maint, column by column: clear a
-- message's body and its raw/HTML file references and stamp bodyPurgedAt; mark a stored file purged; expire an old
-- export; read the retention settings. It never deletes a message, a document or extracted data. Idempotent.
GRANT UPDATE ("bodyText", "bodyPurgedAt", "bodyHtmlFileId", "rawEmlFileId") ON ops.mail_message TO ops_maint;
GRANT UPDATE ("purgedAt") ON ops.stored_file TO ops_maint;
GRANT SELECT ON ops.data_export TO ops_maint;
GRANT UPDATE ("status") ON ops.data_export TO ops_maint;
GRANT SELECT ON ops.settings_entry TO ops_maint;
GRANT SELECT ON ops.document_version TO ops_maint;
-- The issued-file immutability trigger on stored_file reads document (status) when the purge marks a file.
GRANT SELECT ON ops.document TO ops_maint;
