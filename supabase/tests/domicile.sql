-- Domicile, pièces et notifications (après scenario, dispatch, score).
\set ON_ERROR_STOP 1
insert into auth.users (id, raw_user_meta_data) values
 ('00000000-0000-0000-0000-0000000000f1', '{"role":"livreur","full_name":"Yao Domicile","phone":"0700000021","zone":"Cocody","vehicle_type":"moto"}');
set role authenticated; set request.jwt.uid = '00000000-0000-0000-0000-0000000000f1';
-- écriture directe interdite
do $$ begin update profiles set role = 'admin' where id = auth.uid(); raise exception 'x'; exception when insufficient_privilege then null; end $$;
-- pièces : chemin hors de son dossier refusé
do $$ begin perform livreur_set_docs('autre/x.jpg', null, null, null); raise exception 'x'; exception when others then if sqlerrm not like '%invalide%' then raise; end if; end $$;
select livreur_set_docs('00000000-0000-0000-0000-0000000000f1/p.jpg', '00000000-0000-0000-0000-0000000000f1/r.jpg', '00000000-0000-0000-0000-0000000000f1/v.jpg', null);
-- domicile imprécis refusé, puis accepté
do $$ begin perform livreur_set_home('Cocody', 'Angré 8e tranche', 5.40, -3.99, 400); raise exception 'x'; exception when others then if sqlerrm not like '%imprécise%' then raise; end if; end $$;
select livreur_set_home('Cocody', 'Angré 8e tranche', 5.400000, -3.990000, 20);
reset role;
select home_status, commune, quartier from livreurs where id = '00000000-0000-0000-0000-0000000000f1';
select count(*) as controles_prevus, bool_and((due_at at time zone 'Africa/Abidjan')::time between '20:00' and '22:30') as dans_la_plage,
  count(distinct (due_at at time zone 'Africa/Abidjan')::date) as soirs_distincts
from home_checks where livreur_id = '00000000-0000-0000-0000-0000000000f1' and status = 'prevu';
-- le livreur ne voit pas les contrôles à venir
set role authenticated; set request.jwt.uid = '00000000-0000-0000-0000-0000000000f1';
select count(*) as visibles_a_l_avance from home_checks;
-- un autre livreur ne voit pas le domicile
set request.jwt.uid = '00000000-0000-0000-0000-00000000000b'; select count(*) as domiciles_visibles_par_autre from livreur_homes;
-- l'équipe ne peut pas valider sans domicile ni permis
set request.jwt.uid = '00000000-0000-0000-0000-00000000000a';
do $$ begin perform staff_verify_livreur('00000000-0000-0000-0000-0000000000f1', 'verifie', ''); raise exception 'x'; exception when others then if sqlerrm not like '%permis de conduire, domicile vérifié%' then raise; end if; end $$;
-- on avance l'horloge : premier contrôle ouvert, réponse à 30 m → réussi
reset role;
update home_checks set due_at = now() - interval '1 minute', expires_at = now() + interval '29 minutes'
  where id = (select id from home_checks where livreur_id = '00000000-0000-0000-0000-0000000000f1' and status = 'prevu' order by due_at limit 1);
insert into app_secrets values ('push_cron', 'secret-test') on conflict (key) do update set value = excluded.value;
insert into push_subscriptions values ('https://push.example/1', '00000000-0000-0000-0000-0000000000f1', 'k', 'a');
set role anon;
do $$ begin perform * from push_due('mauvais'); raise exception 'x'; exception when others then if sqlerrm not like '%Non autorisé%' then raise; end if; end $$;
select title, url from push_due('secret-test');
set role authenticated; set request.jwt.uid = '00000000-0000-0000-0000-0000000000f1';
select id as cid, done, required from livreur_open_check() \gset
select :done = 0 and :required = 3 as compteur_ok;
select livreur_answer_check(:'cid', 5.40027, -3.99, 15) as r1;  -- ~30 m au nord
-- 2e contrôle : manqué → reprogrammé
reset role;
update home_checks set due_at = now() - interval '40 minutes', expires_at = now() - interval '10 minutes'
  where id = (select id from home_checks where livreur_id = '00000000-0000-0000-0000-0000000000f1' and status = 'prevu' order by due_at limit 1);
set role authenticated; set request.jwt.uid = '00000000-0000-0000-0000-0000000000f1'; select dispatch_tick();
reset role; select count(*) filter (where status = 'manque') as manques, count(*) filter (where status = 'prevu') as encore_prevus
  from home_checks where livreur_id = '00000000-0000-0000-0000-0000000000f1';
-- deux contrôles réussis de plus → domicile validé
do $$ declare i int; begin for i in 1..2 loop
  update home_checks set due_at = now() - interval '1 minute', expires_at = now() + interval '29 minutes'
    where id = (select id from home_checks where livreur_id = '00000000-0000-0000-0000-0000000000f1' and status = 'prevu' order by due_at limit 1);
  perform set_config('request.jwt.uid', '00000000-0000-0000-0000-0000000000f1', true);
  set local role authenticated;
  perform livreur_answer_check((select id from livreur_open_check()), 5.39990, -3.99040, 10);
  reset role;
end loop; end $$;
select home_status from livreurs where id = '00000000-0000-0000-0000-0000000000f1';
select max_spread_m <= 100 as dans_100m, validated_at is not null as date_validation from livreur_homes where livreur_id = '00000000-0000-0000-0000-0000000000f1';
-- validation : toujours bloquée sans permis (moto), sauf dérogation motivée
set role authenticated; set request.jwt.uid = '00000000-0000-0000-0000-00000000000a';
do $$ begin perform staff_verify_livreur('00000000-0000-0000-0000-0000000000f1', 'verifie', ''); raise exception 'x'; exception when others then if sqlerrm not like '%permis de conduire' then raise; end if; end $$;
set request.jwt.uid = '00000000-0000-0000-0000-0000000000f1';
select livreur_set_docs(null, null, null, '00000000-0000-0000-0000-0000000000f1/permis.jpg');
set request.jwt.uid = '00000000-0000-0000-0000-00000000000a';
select staff_verify_livreur('00000000-0000-0000-0000-0000000000f1', 'verifie', '');
-- un contrôle hors zone met le dossier à revoir
set request.jwt.uid = '00000000-0000-0000-0000-0000000000f1';
select livreur_set_home('Cocody', 'Angré 8e tranche', 5.40, -3.99, 20);
reset role;
update home_checks set due_at = now() - interval '1 minute', expires_at = now() + interval '29 minutes'
  where id = (select id from home_checks where livreur_id = '00000000-0000-0000-0000-0000000000f1' and status = 'prevu' order by due_at limit 1);
set role authenticated; set request.jwt.uid = '00000000-0000-0000-0000-0000000000f1';
select livreur_answer_check((select id from livreur_open_check()), 5.41, -3.99, 10) as loin;
reset role; select home_status from livreurs where id = '00000000-0000-0000-0000-0000000000f1';
-- notification de mission
update settings set dispatch_mode = 'semi';
select count(*) as avant from push_queue where title like 'Nouvelle mission%';
update orders set status = 'affectee', livreur_id = '00000000-0000-0000-0000-0000000000f1', assigned_at = now()
  where id = (select id from orders where status = 'confirmee' limit 1);
select count(*) as notif_mission from push_queue where title like 'Nouvelle mission%';
-- le livreur ne peut pas se relancer seul ; l'équipe relance, et la série repart de zéro
set role authenticated; set request.jwt.uid = '00000000-0000-0000-0000-0000000000f1';
do $$ begin perform livreur_set_home('Cocody', 'Angré', 5.41, -3.99, 10); raise exception 'x'; exception when others then if sqlerrm not like '%à revoir%' then raise; end if; end $$;
set request.jwt.uid = '00000000-0000-0000-0000-00000000000a';
select staff_restart_home('00000000-0000-0000-0000-0000000000f1');
reset role;
do $$ declare c uuid; begin
  if (select count(*) from home_checks where livreur_id = '00000000-0000-0000-0000-0000000000f1' and status = 'prevu') <> 3 then raise exception 'relance : 3 contrôles attendus'; end if;
  -- trois contrôles manqués de suite → à revoir
  for i in 1..3 loop
    update home_checks set due_at = now() - interval '40 minutes', expires_at = now() - interval '10 minutes'
      where id = (select id from home_checks where livreur_id = '00000000-0000-0000-0000-0000000000f1' and status = 'prevu' order by due_at limit 1);
    perform home_tick();
    if (select home_status from livreurs where id = '00000000-0000-0000-0000-0000000000f1') <> (case when i = 3 then 'a_revoir' else 'en_cours' end) then raise exception 'manqué % : statut inattendu', i; end if;
  end loop;
end $$;
-- le commerçant ne lit aucune fiche de livreur
set role authenticated; set request.jwt.uid = '00000000-0000-0000-0000-00000000000c';
do $$ begin if (select count(*) from livreurs) + (select count(*) from livreur_homes) <> 0 then raise exception 'fuite de la fiche livreur'; end if;
  if (select count(*) from orders o, vendeur_order_livreur(o.id)) = 0 then raise exception 'livreur de la commande introuvable'; end if; end $$;
reset role;
select 'DOMICILE_OK';
