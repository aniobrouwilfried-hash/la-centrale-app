-- Affectation semi-automatique et automatique (à jouer après scenario.sql).
\set ON_ERROR_STOP 1
insert into auth.users (id, raw_user_meta_data) values
 ('00000000-0000-0000-0000-0000000000e1', '{"role":"livreur","full_name":"Livreur Riviera","phone":"0700000011","zone":"Riviera"}'),
 ('00000000-0000-0000-0000-0000000000e2', '{"role":"livreur","full_name":"Livreur Plateau","phone":"0700000012","zone":"Plateau"}');

set role authenticated; set request.jwt.uid = '00000000-0000-0000-0000-00000000000a';
select staff_verify_livreur('00000000-0000-0000-0000-0000000000e1', 'verifie', 'Test : dossier papier vérifié', true);
select staff_verify_livreur('00000000-0000-0000-0000-0000000000e2', 'verifie', 'Test : dossier papier vérifié', true);
set request.jwt.uid = '00000000-0000-0000-0000-0000000000e1'; select livreur_set_available(true);
set request.jwt.uid = '00000000-0000-0000-0000-0000000000e2'; select livreur_set_available(true);

-- ---------- Mode semi ----------
reset role; update settings set dispatch_mode = 'semi';
set role authenticated; set request.jwt.uid = '00000000-0000-0000-0000-00000000000c';
select vendeur_create_order('Client A','0101','Riviera 3','','Riviera','sac',5000,'a_la_livraison',5000,'','') as o1 \gset
select client_token as t1 from vendeur_order_secrets(:'o1') \gset
reset request.jwt.uid; set role anon; select client_confirm(:'t1', '', '', null, null, '10h-12h', '');
reset role; select status = 'confirmee' as semi_reste_a_affecter from orders where id = :'o1';
-- un livreur ne voit pas les suggestions
set role authenticated; set request.jwt.uid = '00000000-0000-0000-0000-0000000000e1';
do $$ begin perform * from dispatch_suggestions((select id from orders order by created_at desc limit 1)); raise exception 'x'; exception when others then if sqlerrm not like '%Non autorisé%' then raise; end if; end $$;
-- l'agent voit les suggestions : le livreur de Riviera en premier
set request.jwt.uid = '00000000-0000-0000-0000-00000000000a';
select badge_code, full_name, score, reasons from dispatch_suggestions(:'o1');
select full_name = 'Livreur Riviera' as meilleur_riviera from dispatch_suggestions(:'o1') limit 1;
select staff_assign_best(:'o1') is not null as affecte_en_un_clic;
reset role; select o.status, p.full_name from orders o join profiles p on p.id = o.livreur_id where o.id = :'o1';

-- ---------- Mode auto ----------
update settings set dispatch_mode = 'auto', offer_timeout_min = 5;
set role authenticated; set request.jwt.uid = '00000000-0000-0000-0000-00000000000c';
select vendeur_create_order('Client B','0102','Plateau','','Plateau','montre',8000,'a_la_livraison',8000,'','') as o2 \gset
select client_token as t2 from vendeur_order_secrets(:'o2') \gset
reset request.jwt.uid; set role anon; select client_confirm(:'t2', '', '', null, null, '', '');
reset role; select o.status = 'affectee' as auto_affectee, p.full_name = 'Livreur Plateau' as auto_bon_livreur
  from orders o join profiles p on p.id = o.livreur_id where o.id = :'o2';
-- le livreur Plateau refuse : la mission passe au suivant, jamais de nouveau à lui
set role authenticated; set request.jwt.uid = '00000000-0000-0000-0000-0000000000e2';
select livreur_respond(:'o2', false, 'trop loin');
reset role; select o.status = 'affectee' as reproposee, o.livreur_id <> '00000000-0000-0000-0000-0000000000e2' as autre_livreur from orders o where o.id = :'o2';
-- le suivant ne répond pas : après le délai, la proposition expire et passe encore au suivant
update orders set assigned_at = now() - interval '6 minutes' where id = :'o2';
select livreur_id as premier from orders where id = :'o2' \gset
set role authenticated; set request.jwt.uid = '00000000-0000-0000-0000-00000000000a';
select dispatch_tick() >= 1 as tick_agit;
reset role; select livreur_id is distinct from :'premier' as expiree_et_reproposee,
  (select count(*) from dispatch_refusals where order_id = :'o2') as nb_refus from orders where id = :'o2';
-- plus personne : la commande reste à affecter avec une alerte
update livreurs set available = false;
update orders set assigned_at = now() - interval '6 minutes' where id = :'o2' and status = 'affectee';
set role authenticated; set request.jwt.uid = '00000000-0000-0000-0000-00000000000a';
select dispatch_tick();
reset role; select status, livreur_id is null as sans_livreur,
  exists (select 1 from order_events where order_id = :'o2' and type = 'aucun_livreur') as alerte from orders where id = :'o2';
-- anon ne peut pas lancer la tâche de fond
set role anon;
do $$ begin perform dispatch_tick(); raise exception 'x'; exception when insufficient_privilege then null; end $$;
reset role; update settings set dispatch_mode = 'semi';
select 'DISPATCH_OK';
