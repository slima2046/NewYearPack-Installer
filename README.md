# 🎄 NewYearPack Installer

Установщик сборки Minecraft **26.4.1 (Fabric)** для компании друзей: запустил, нажал одну кнопку, играешь.

Снег, гирлянда, которая загорается по ходу установки, и крутящийся 3D-талисман в новогодней шапке.

<!-- Скриншот: положи его в docs/screenshot.png и раскомментируй строку ниже -->
<!-- ![Окно установщика](docs/screenshot.png) -->

## Две версии

| | **Final** | **Admin** |
|---|---|---|
| Для кого | друзья: поставить и не думать | автор сборки |
| Кто задаёт набор модов | задаётся при сборке exe | при сборке или прямо в окне |
| Добавить или заменить мод в готовом exe | нельзя | можно, через скрытое меню |
| Снять галочку с мода перед установкой | можно | можно |

### Скрытая админ-панель (только Admin)

Зажми **Shift** и **5 раз** кликни по фигуре слева.

- Добавить `.jar` или шейдер `.zip`; новая версия мода заменяет старую.
- Убрать мод или шейдер, вернуть встроенный набор.
- Если не хватает зависимости, панель покажет какой, а установка не начнётся.

Изменения из готового exe сохраняются в папке `NewYearPack-mods` рядом с ним, поэтому передавать их нужно вместе. Пароля у панели нет.

## Что умеет

- Ставит моды и шейдеры из самого установщика, без скачивания по одному.
- Находит `.minecraft`, инстансы Freesm, Prism, PolyMC, Modrinth App и CurseForge; любую папку можно выбрать вручную.
- Может установить [Freesm Launcher](https://github.com/FreesmTeam/FreesmLauncher) и создать в нём готовый инстанс.
- Ставит [Fabric Loader](https://fabricmc.net/use/installer/) в `.minecraft` (нужен интернет).
- Переносит старые моды на рабочий стол в «Перенесённые моды», а при ошибке откатывает изменения.

Работа проверялась не на всех лаунчерах. TLauncher и Legacy Launcher поддерживаются через стандартную папку `.minecraft`.

## Моды

| Мод | Зачем | Лицензия |
|---|---|---|
| [Sodium](https://github.com/CaffeineMC/sodium) | производительность рендера | Polyform Shield 1.0.0 |
| [Iris](https://github.com/IrisShaders/Iris) | шейдеры | LGPL-3.0 |
| [Lithium](https://github.com/CaffeineMC/lithium-fabric) | оптимизация игровой логики | LGPL-3.0 |
| [ImmediatelyFast](https://github.com/RaphiMC/ImmediatelyFast) | оптимизация отрисовки | LGPL-3.0 |
| [Entity Culling](https://modrinth.com/mod/entityculling) | не рисует невидимые объекты | tr7zw Protective License |
| [FerriteCore](https://github.com/malte0811/FerriteCore) | меньше расход памяти | MIT |
| [JourneyMap](http://journeymap.info) | карта | All Rights Reserved |
| [Litematica](https://github.com/maruohon/litematica) | схемы построек | LGPL-3.0 |
| [Fabric API](https://github.com/FabricMC/fabric-api) | библиотека | Apache-2.0 |
| [MaLiLib](https://github.com/maruohon/malilib) | библиотека для Litematica | LGPL-3.0 |

Шейдеры: [Complementary Reimagined](https://modrinth.com/shader/complementary-reimagined), [Complementary Unbound](https://modrinth.com/shader/complementary-unbound), [Photon](https://github.com/sixthsurge/photon). Включаются в игре в настройках шейдеров.

## Сборка из исходников

Нужны Windows 10/11 x64, [Node.js](https://nodejs.org) и интернет.

Версии лежат в папках [`final`](final) и [`admin`](admin): все пути ниже считаются от выбранной папки.

1. Положи моды в `assets/mods`, шейдеры в `assets/shaders`.
2. Для установки Freesm положи его установщик в `assets/freesm-setup.exe`.
3. Запусти `BUILD.bat`. Результат: `dist/NewYearPack-Installer.exe`.

`TEST-RUN.bat` открывает окно без сборки. Версия игры меняется в `manifest.json`.

Сделано на [Electron](https://www.electronjs.org). Exe не подписан: если SmartScreen предупредит, нажми «Подробнее» → «Выполнить в любом случае».

---

Моды, шейдеры и лаунчер принадлежат их авторам. Проект не связан с Mojang, Microsoft и Anthropic. Создано с помощью Claude.

## Лицензия

Лицензия [MIT](LICENSE) распространяется только на исходный код установщика. Сторонние ресурсы (моды, шейдеры, изображения, музыка, 3D-модели и логотипы) не входят в её действие и принадлежат их правообладателям.
