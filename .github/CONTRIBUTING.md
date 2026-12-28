# Ветки и выпуски FreightFlow

Начинайте работу от актуальной `main`. Для новой функции используйте `feature/…`, для исправления — `fix/…`.

```sh
git fetch origin
git switch --no-track -c feature/route-comparison origin/main
```

Собирайте в один коммит связанную правку и её тесты. Независимые изменения оставляйте отдельными коммитами. В pull request укажите, что поменялось и как это проверить.

## Как выпустить изменения

1. Откройте pull request в `main` из рабочей ветки. Проверьте список коммитов и разницу файлов, дождитесь проверок Go, интерфейса и CodeQL.
2. Выберите **Rebase and merge**. GitHub добавит коммиты в `main` по отдельности. Их идентификаторы могут измениться. Рабочую ветку сохраните.
3. Проверьте сборку из `main`. Для выпуска поставьте новый тег на проверенный коммит и опубликуйте описание изменений. Уже опубликованные теги оставьте на месте.
4. Синхронизируйте `develop` с `main`, если в `develop` нет самостоятельных изменений.

```sh
git fetch origin
git switch main
git merge --ff-only origin/main
git switch develop
git merge --ff-only origin/develop
git merge-base --is-ancestor develop origin/main && git merge --ff-only origin/main && git push origin develop
git switch main
```

Если ветки разошлись, остановитесь и проверьте `git log --left-right --oneline origin/main...develop`. Перенесите нужные изменения через отдельный pull request. Не используйте принудительную отправку.

## История версий 1.3 и 1.4

Эти два выпуска вошли в `main` по одному коммиту. Подробная история осталась в [integration/v1.3.0](https://github.com/ht2473/FreightFlow_v2/commits/integration/v1.3.0/) и [feature/v1.4.0](https://github.com/ht2473/FreightFlow_v2/commits/feature/v1.4.0/). Сравнивайте содержимое ветки с тегом её выпуска командой `git diff v1.4.0 origin/feature/v1.4.0`. Счётчик GitHub показывает различия в истории коммитов.
