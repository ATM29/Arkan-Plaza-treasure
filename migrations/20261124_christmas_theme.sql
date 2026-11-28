-- Christmas presentation only. Stable team IDs preserve players, scores, media and progress.
insert into public.teams (id, name, color, mascot, god, chant) values
  ('sapphire_scarabs', 'Snowflake Sleighs', '#2b6cb0', '❄️ Snowflake', 'The North Star', 'Snowflakes bright, sleigh bells ring — Arkan Christmas, do your thing!'),
  ('crimson_cobras', 'Crimson Reindeer', '#a93240', '🦌 Reindeer', 'Rudolph', 'Antlers up and noses glow — Crimson Reindeer, ho ho ho!'),
  ('emerald_ibises', 'Emerald Elves', '#246347', '🧝 Elf', 'The Head Elf', 'Wrap it, stack it, festive cheer — Emerald Elves are here this year!'),
  ('golden_jackals', 'Golden Gingerbread', '#94701d', '🍪 Gingerbread', 'The Gingerbread Baker', 'Sugar, spice and hearts of gold — our Christmas story will be told!'),
  ('violet_vultures', 'Sugarplum Stars', '#7d3c98', '⭐ Star', 'The Sugarplum Fairy', 'Sugarplum sparkle, starlight glow — Arkan Christmas, steal the show!')
on conflict (id) do update set name=excluded.name, color=excluded.color, mascot=excluded.mascot, god=excluded.god, chant=excluded.chant;
