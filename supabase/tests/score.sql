-- Score qualité (à jouer après scenario.sql et dispatch.sql).
\set ON_ERROR_STOP 1
-- Koffi (b) a livré la commande du scénario : il peut voir son score, pas celui d'un autre
set role authenticated; set request.jwt.uid = '00000000-0000-0000-0000-00000000000b';
select livreur_score() ->> 'total' as total_koffi, livreur_score() ->> 'level' as niveau;
select jsonb_path_query(livreur_score(), '$.components[*] ? (@.key == "formation")') ->> 'points' as formation_pts;
do $$ begin perform livreur_score('00000000-0000-0000-0000-0000000000e1'); raise exception 'x'; exception when others then if sqlerrm not like '%Non autorisé%' then raise; end if; end $$;
-- un module validé à 5/5 rapporte tout son poids, 4/5 en rapporte 80 %
select training_submit('securite-routiere', 5, 5);
select training_submit('argent', 4, 5);
select (jsonb_path_query(livreur_score(), '$.components[*] ? (@.key == "formation")') ->> 'points')::numeric as formation_apres;
-- avis client sur la commande du scénario
reset role;
select s.client_token as tok from order_secrets s join orders o on o.id = s.order_id where o.status in ('livree','cloturee') limit 1 \gset
set role anon;
select client_rating(:'tok') is null as pas_encore_note;
select client_rate(:'tok', 2, 'en retard');
select client_rating(:'tok') as note;
do $$ begin perform client_rate((select 'x'), 5); raise exception 'x'; exception when others then if sqlerrm not like '%Lien invalide%' then raise; end if; end $$;
reset role;
select count(*) = 1 as ticket_avis_bas from tickets where category = 'avis';
set role authenticated; set request.jwt.uid = '00000000-0000-0000-0000-00000000000b';
select jsonb_path_query(livreur_score(), '$.components[*] ? (@.key == "avis")') as avis;
-- l'équipe voit le score de tout livreur ; le classement l'utilise
set request.jwt.uid = '00000000-0000-0000-0000-00000000000a';
select livreur_score('00000000-0000-0000-0000-0000000000e1') ->> 'total' as total_riviera;
reset role; update livreurs set available = true;
set role authenticated; set request.jwt.uid = '00000000-0000-0000-0000-00000000000c';
select vendeur_create_order('Client C','0103','Riviera','','Riviera','x',1000,'a_la_livraison',1000,'','') as o3 \gset
select client_token as t3 from vendeur_order_secrets(:'o3') \gset
reset request.jwt.uid; set role anon; select client_confirm(:'t3', '', '', null, null, '', '');
set role authenticated; set request.jwt.uid = '00000000-0000-0000-0000-00000000000a';
select full_name, score, reasons from dispatch_suggestions(:'o3');
reset role;
select 'SCORE_OK';
