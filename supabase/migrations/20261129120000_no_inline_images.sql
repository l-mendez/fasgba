-- Image columns hold a storage path or URL, never an inline data: URI.
-- Tournament 49 stored a 380 KB base64 JPEG in tournaments.image. Every query
-- listing tournaments shipped it, which exhausted the Supabase egress quota.
-- No page renders a data: image (isImageReference drops them), so clearing it
-- changes nothing visible.

update public.tournaments set image = null where image like 'data:%';
update public.news set image = null where image like 'data:%';
update public.clubs set image = null where image like 'data:%';
update public.courses set image = null where image like 'data:%';
update public.arbitros set photo = null where photo like 'data:%';
update public.profesores set foto = null where foto like 'data:%';

alter table public.tournaments add constraint tournaments_image_not_inline check (image not like 'data:%');
alter table public.news add constraint news_image_not_inline check (image not like 'data:%');
alter table public.clubs add constraint clubs_image_not_inline check (image not like 'data:%');
alter table public.courses add constraint courses_image_not_inline check (image not like 'data:%');
alter table public.arbitros add constraint arbitros_photo_not_inline check (photo not like 'data:%');
alter table public.profesores add constraint profesores_foto_not_inline check (foto not like 'data:%');
