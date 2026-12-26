-- Rename the retained second crew in place; never reactivate archived rows.
-- Apply after 20261124_two_christmas_teams.sql. No roster/score/media/reset changes.
begin;
update public.teams set name='Sugarplum Stars',color='#7d3c98',mascot='⭐ Star',
 god='The Sugarplum Fairy',
 chant='Sugarplum sparkle, starlight glow — Arkan Christmas, steal the show!'
where id='crimson_cobras';
commit;
