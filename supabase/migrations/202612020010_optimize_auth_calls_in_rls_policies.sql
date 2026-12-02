ALTER POLICY "admin users read own record"
ON public.admin_users
USING (user_id = (SELECT auth.uid()));

ALTER POLICY "Admin can insert match results"
ON public.match_results
WITH CHECK (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');

ALTER POLICY "Admin can read match results"
ON public.match_results
USING (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');

ALTER POLICY "Admin can update match results"
ON public.match_results
USING (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin')
WITH CHECK (((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') = 'admin');