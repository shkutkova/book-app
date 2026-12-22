-- Когда книга добавлена в библиотеку — чтобы в «Книгах» и «Фанфиках» новые были сверху.
-- У уже добавленных дата неизвестна (остаётся пустой), у новых ставится сама. Можно запускать повторно.
alter table library add column if not exists added_at timestamptz;
alter table library alter column added_at set default now();
