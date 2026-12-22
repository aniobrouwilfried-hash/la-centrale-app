-- Parcours complet d'une livraison, joué rôle par rôle.
\set ON_ERROR_STOP 1
insert into auth.users (id, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a', '{"role":"livreur","full_name":"Awa Admin","phone":"0700000001"}'),
 ('00000000-0000-0000-0000-00000000000b', '{"role":"livreur","full_name":"Koffi Kouassi","phone":"0700000002","zone":"Cocody"}'),
 ('00000000-0000-0000-0000-00000000000c', '{"role":"vendeur","full_name":"Naya Touré","phone":"0700000003","business_name":"Maison Naya","zone":"Angré"}'),
 ('00000000-0000-0000-0000-00000000000d', '{"role":"admin","full_name":"Pirate","phone":"0700000004"}');
-- un faux "admin" à l'inscription devient livreur
select role from profiles where phone = '0700000004';
update profiles set role = 'admin' where phone = '0700000001'; -- promotion initiale (faite en SQL à l'installation)
delete from livreurs where id = '00000000-0000-0000-0000-00000000000a';

set role authenticated;
-- vendeur non validé : refusé
set request.jwt.uid = '00000000-0000-0000-0000-00000000000c';
do $$ begin perform vendeur_create_order('Ama','0101','Riviera Palmeraie','pharmacie','Riviera','robe',35000,'a_la_livraison',35000,'14h-16h',''); raise exception 'aurait dû échouer'; exception when others then if sqlerrm not like '%non encore validé%' then raise; end if; end $$;

-- admin valide le vendeur et le livreur
set request.jwt.uid = '00000000-0000-0000-0000-00000000000a';
select staff_validate_vendeur('00000000-0000-0000-0000-00000000000c', true);
select staff_verify_livreur('00000000-0000-0000-0000-00000000000b', 'verifie', 'Test : dossier papier vérifié', true);

-- vendeur crée la commande
set request.jwt.uid = '00000000-0000-0000-0000-00000000000c';
select vendeur_create_order('Ama Kone','0101020304','Riviera Palmeraie','pharmacie','Riviera','robe',35000,'a_la_livraison',35000,'14h-16h','') as oid \gset
select ref, status, delivery_fee, livreur_amount, platform_amount from orders where id = :'oid';
select pickup_code as pc, client_token as tok from vendeur_order_secrets(:'oid') \gset
-- un livreur ne peut pas lire les secrets
set request.jwt.uid = '00000000-0000-0000-0000-00000000000b';
do $$ begin perform count(*) from order_secrets; raise exception 'secrets lisibles'; exception when insufficient_privilege then null; end $$;
select count(*) as secrets_via_fonction from vendeur_order_secrets(:'oid');

-- client (anon) confirme
reset request.jwt.uid; set role anon;
select ref, status, business_name, delivery_code from client_get_order(:'tok');
select client_confirm(:'tok', 'Riviera Palmeraie, rue X', 'pharmacie', 5.36, -3.96, '14h-16h', 'appeler avant');
do $$ begin perform client_get_order('court'); end $$;
do $$ begin perform count(*) from orders; raise exception 'orders lisibles par anon'; exception when insufficient_privilege then null; end $$;

-- dispatch affecte
set role authenticated; set request.jwt.uid = '00000000-0000-0000-0000-00000000000a';
select staff_assign(:'oid', '00000000-0000-0000-0000-00000000000b');

-- livreur
set request.jwt.uid = '00000000-0000-0000-0000-00000000000b';
select livreur_set_available(true);
select livreur_respond(:'oid', true);
do $$ begin perform livreur_pickup((select id from orders limit 1), '9999x'); raise exception 'x'; exception when others then if sqlerrm not like '%incorrect%' then raise; end if; end $$;
select livreur_pickup(:'oid', :'pc');
reset role; select delivery_code as dc from order_secrets where order_id = :'oid' \gset
set role anon; select status, delivery_code = :'dc' as code_visible_client, livreur_badge from client_get_order(:'tok');
set role authenticated; set request.jwt.uid = '00000000-0000-0000-0000-00000000000b';
select livreur_deliver(:'oid', :'dc');
select livreur_declare_payment(:'oid', 'wave', 35000, 'TX123');
select id as pid from payments limit 1 \gset
select livreur_remit(:'pid', 'REV-1');

-- finance
set request.jwt.uid = '00000000-0000-0000-0000-00000000000a';
select finance_check_payment(:'pid', 'valide', 'ok');
select finance_close_order(:'oid');
select * from staff_kpis();
select type, actor_label from order_events where order_id = :'oid' order by id;
-- vendeur voit le nom du livreur
set request.jwt.uid = '00000000-0000-0000-0000-00000000000c';
select full_name from profiles order by full_name;
set role anon; select * from public_badge('lc-001001');

-- Forum et formation
reset role; set role authenticated;
set request.jwt.uid = '00000000-0000-0000-0000-00000000000b';
select forum_post('Bonjour à tous, attention aux travaux à Angré.') as post \gset
select forum_post('Merci !', :'post');
select training_submit('securite-routiere', 4, 5) as passed;
select count(*) as posts_vus_livreur from forum_posts;
set request.jwt.uid = '00000000-0000-0000-0000-00000000000c';
select count(*) as posts_vus_vendeur from forum_posts;
do $$ begin perform forum_post('spam'); raise exception 'x'; exception when others then if sqlerrm not like '%réservé%' then raise; end if; end $$;
set request.jwt.uid = '00000000-0000-0000-0000-00000000000a';
select staff_moderate(:'post', true, false, 'test');
set request.jwt.uid = '00000000-0000-0000-0000-00000000000d';
select count(*) as posts_vus_non_verifie from forum_posts;
reset role;
-- les visiteurs sans compte ne peuvent appeler que les fonctions publiques
set role anon;
do $$ begin perform public.vendeur_create_order('a','b','c','d','Riviera','e',1,'prepaye',0,'',''); raise exception 'anon a pu appeler'; exception when insufficient_privilege then null; end $$;
reset role;
select 'SCENARIO_OK';
