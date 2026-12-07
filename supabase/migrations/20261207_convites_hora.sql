-- R286: a hora da reunião no convite de apontamento (o worklog do convidado nasce nela, não às 09:00).
-- O painel funciona antes e depois deste SQL: sem a coluna o convidado segue às 09:00 (api/apontar.js repete o insert sem `hora`).
alter table public.jirainsight_convites add column if not exists hora text;
notify pgrst, 'reload schema';
