drop policy if exists "Admins manage live sessions" on public.match_live_sessions;
drop policy if exists "Public can read public live sessions" on public.match_live_sessions;
create policy "Anonymous can read public live sessions"
 on public.match_live_sessions for select to anon using (is_public = true);
create policy "Authenticated can read public and admin live sessions"
 on public.match_live_sessions for select to authenticated
 using (is_public = true or (select private.is_admin()));
create policy "Admins insert live sessions"
 on public.match_live_sessions for insert to authenticated
 with check ((select private.is_admin()));
create policy "Admins update live sessions"
 on public.match_live_sessions for update to authenticated
 using ((select private.is_admin()))
 with check ((select private.is_admin()));
create policy "Admins delete live sessions"
 on public.match_live_sessions for delete to authenticated
 using ((select private.is_admin()));
