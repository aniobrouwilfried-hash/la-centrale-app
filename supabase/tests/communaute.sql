-- Communauté (après les autres tests). b = Koffi (vérifié), e1/e2 = livreurs vérifiés, a = admin (livreur role 'livreur' in mock? voir), c = vendeur.
\set ON_ERROR_STOP 1
set role authenticated;
-- vendeur exclu
set request.jwt.uid = '00000000-0000-0000-0000-00000000000c';
do $$ begin perform community_feed(); raise exception 'x'; exception when others then if sqlerrm not like '%réservée%' then raise; end if; end $$;
-- lecture directe des profils interdite aux membres (téléphone)
set request.jwt.uid = '00000000-0000-0000-0000-0000000000e1';
select count(*) as profils_autres_visibles from profiles where id not in (auth.uid());
-- numéro de téléphone refusé
do $$ begin perform community_post('Appelez-moi au 07 01 02 03 04', 'discussion'); raise exception 'x'; exception when others then if sqlerrm not like '%numéro%' then raise; end if; end $$;
-- annonce réservée à l'équipe
do $$ begin perform community_post('Annonce', 'annonce'); raise exception 'x'; exception when others then if sqlerrm not like '%réservées%' then raise; end if; end $$;
-- photo d'un autre dossier refusée
do $$ begin perform community_post('Photo', 'discussion', '', array['autre/x.jpg']); raise exception 'x'; exception when others then if sqlerrm not like '%invalide%' then raise; end if; end $$;
select community_post('Quelqu''un connaît un bon mécanicien à Riviera ?', 'entraide', 'Riviera', array['00000000-0000-0000-0000-0000000000e1/p1.jpg']) as q \gset
select community_post('Gros embouteillage pont HKB', 'alerte', 'Plateau') as alerte \gset
set request.jwt.uid = '00000000-0000-0000-0000-0000000000e2';
select community_post('Oui, chez Moussa derrière la station', null, null, '{}', :'q') as rep \gset
select community_react(:'rep', 'utile') as on1;
select community_react(:'alerte', 'confirme');
select community_follow('00000000-0000-0000-0000-0000000000e1', true);
select jsonb_array_length(community_feed('contacts')) as fil_contacts;
select (community_feed('tout', 'alerte') -> 0 ->> 'category') as cat;
set request.jwt.uid = '00000000-0000-0000-0000-0000000000e1';
select community_best_answer(:'q', :'rep');
select (community_thread(:'q') -> 'post' ->> 'comments')::int as nb_comments, community_thread(:'q') -> 'comments' -> 0 ->> 'id' = :'rep' as meilleure_en_tete;
select (community_profile('00000000-0000-0000-0000-0000000000e2') ->> 'best_answers')::int as best, community_profile('00000000-0000-0000-0000-0000000000e2') ? 'phone' as expose_tel;
select jsonb_array_length(community_top_helpers()) >= 1 as top;
-- messages privés
select dm_send('00000000-0000-0000-0000-0000000000e2', 'Merci ! Tu peux m''envoyer son numéro ?');
set request.jwt.uid = '00000000-0000-0000-0000-0000000000e2';
select (community_badges() ->> 'unread_dm')::int as non_lus;
select jsonb_array_length(dm_thread('00000000-0000-0000-0000-0000000000e1') -> 'messages') as msgs;
select (community_badges() ->> 'unread_dm')::int as non_lus_apres;
select dm_send('00000000-0000-0000-0000-0000000000e1', 'Oui : 07 00 00 00 99');
-- blocage
select community_block('00000000-0000-0000-0000-0000000000e1', true);
set request.jwt.uid = '00000000-0000-0000-0000-0000000000e1';
do $$ begin perform dm_send('00000000-0000-0000-0000-0000000000e2', 'Allo ?'); raise exception 'x'; exception when others then if sqlerrm not like '%ne pouvez pas%' then raise; end if; end $$;
-- signalements : 3 → masqué
set request.jwt.uid = '00000000-0000-0000-0000-00000000000b'; select community_report(:'alerte', 'faux');
set request.jwt.uid = '00000000-0000-0000-0000-0000000000e2'; select community_report(:'alerte', 'faux');
reset role; insert into auth.users (id, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000e3', '{"role":"livreur","full_name":"L3","phone":"0700000013","zone":"Plateau"}');
reset role; update livreurs set status = 'verifie' where id = '00000000-0000-0000-0000-0000000000e3'; set role authenticated;
set request.jwt.uid = '00000000-0000-0000-0000-0000000000e3'; select community_report(:'alerte', 'spam');
reset role; select hidden from forum_posts where id = :'alerte';
set role authenticated; set request.jwt.uid = '00000000-0000-0000-0000-0000000000e3';
select count(*) as alerte_visible from jsonb_array_elements(community_feed()) x where x ->> 'id' = :'alerte';
-- l'équipe voit le signalement et rétablit
reset role; update profiles set role = 'admin' where id = '00000000-0000-0000-0000-00000000000a'; set role authenticated;
set request.jwt.uid = '00000000-0000-0000-0000-00000000000a';
select jsonb_array_length(staff_reports() -> 'posts') as a_traiter;
select staff_handle_report(:'alerte', null, false);
select community_post('Bienvenue dans la communauté !', 'annonce');
reset role; select count(*) > 0 as notif_dm from push_queue where title = 'Yao Domicile' or body like 'Merci%';
-- identité : l'équipe apparaît sous le nom LA CENTRALE, l'agent reste dans le journal
insert into push_subscriptions values ('https://push.example/e3', '00000000-0000-0000-0000-0000000000e3', 'k', 'a') on conflict do nothing;
set role authenticated; set request.jwt.uid = '00000000-0000-0000-0000-0000000000e3';
select community_post('Une question', 'entraide') as q3 \gset
set request.jwt.uid = '00000000-0000-0000-0000-00000000000a';
select community_post('Voici la réponse', null, null, '{}', :'q3');
set request.jwt.uid = '00000000-0000-0000-0000-0000000000e3';
do $$ begin
  if community_feed()::text like '%Awa Admin%' then raise exception 'nom de l''agent visible dans le fil'; end if;
  if community_feed()::text not like '%LA CENTRALE%' then raise exception 'LA CENTRALE absente du fil'; end if;
end $$;
do $$ begin perform public_name('00000000-0000-0000-0000-00000000000a'); raise exception 'x'; exception when insufficient_privilege then null; end $$;
reset role;
do $$ begin
  if exists (select 1 from push_queue where title || body like '%Awa Admin%') then raise exception 'nom de l''agent dans une notification'; end if;
  if not exists (select 1 from push_queue where title = 'LA CENTRALE a répondu') then raise exception 'notification attendue'; end if;
  if exists (select 1 from order_events where actor_label like '%Awa%') then raise exception 'nom de l''agent dans l''historique'; end if;
  if not exists (select 1 from order_events where actor_label = 'LA CENTRALE' and actor_id = '00000000-0000-0000-0000-00000000000a') then raise exception 'agent non tracé'; end if;
  if not exists (select 1 from audit_log where action = 'communaute_publication' and actor_id = '00000000-0000-0000-0000-00000000000a') then raise exception 'publication absente du journal'; end if;
end $$;
select 'COMMUNAUTE_OK';
