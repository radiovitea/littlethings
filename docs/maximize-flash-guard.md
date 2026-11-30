# maximize-flash-guard — окно не мелькает на соседнем мониторе при распахивании

Эффект KWin для Plasma 6. Заменяет стандартную анимацию «Растягивание»: окно так же плавно распахивается и восстанавливается, но не залезает на соседний монитор.

Если мониторов несколько, то при распахивании или восстановлении окна (двойной клик по заголовку, кнопка «Распахнуть», Meta+PgUp) на соседнем мониторе на мгновение мелькает кусок этого окна. Особенно заметно с Firefox и LibreWolf, но бывает и с Edge и Discord.

## Откуда мелькание

Причин две, и обе видны только на нескольких мониторах:

1. **Firefox.** Страницу он рисует в отдельном слое (несинхронизированная подповерхность Wayland). Когда окно меняет размер, этот слой обновляется на кадр раньше или позже самого окна. В этот кадр страница уже нового размера, а окно ещё на старом месте, или наоборот, и страница торчит из окна на соседний монитор. KWin честно показывает этот кадр.
2. **«Растягивание».** В первом кадре восстановления стандартная анимация растягивает окно до размера распахнутого вместе с тенью. Тень выходит за край экрана и попадает на соседний монитор, у меня на 67 пикселей.

## Как работает

- Анимация та же, что у «Растягивания»: за основу взят эффект `maximize` из KWin. Поменян только первый кадр восстановления. Он чуть уже, ровно настолько, чтобы окно вместе с тенью оставалось на своём мониторе, и сужается только с той стороны, где стоит другой монитор. На глаз разницы нет.
- 0,6 секунды после команды распахнуть или восстановить эффект следит за всеми слоями окна. Если какой-то слой вылезает за свой монитор, окно в этот момент обрезается по краю монитора: на соседний монитор ничего не попадает, а само окно остаётся видимым.
- Если в это время начать перетаскивать окно, эффект сразу отходит в сторону и не мешает.

## Что нужно

- KDE Plasma 6, сеанс Wayland
- `kpackagetool6` и `kwriteconfig6`: входят в Plasma 6, отдельно ставить не нужно

Проверено на CachyOS с Plasma 6.8 (Wayland), NVIDIA и двумя мониторами.

## Установка

```
git clone https://github.com/radiovitea/littlethings.git
cd littlethings
kpackagetool6 -t KWin/Effect -i kwin-effects/maximize-flash-guard
```

Потом открой «Параметры системы → Эффекты рабочего стола», найди «Растягивание без мерцания», выбери его вместо стандартного «Растягивания» и нажми «Применить».

Или то же самое командами:

```
kwriteconfig6 --file kwinrc --group Plugins --key maximizeEnabled false
kwriteconfig6 --file kwinrc --group Plugins --key maximizeflashguardEnabled true
dbus-send --session --type=method_call --dest=org.kde.KWin /Effects org.kde.kwin.Effects.unloadEffect string:maximize
dbus-send --session --type=method_call --dest=org.kde.KWin /Effects org.kde.kwin.Effects.loadEffect string:maximizeflashguard
```

Стандартное «Растягивание» обязательно должно быть выключено, иначе две анимации наложатся друг на друга.

## Обновление

```
cd littlethings
git pull
kpackagetool6 -t KWin/Effect -u kwin-effects/maximize-flash-guard
dbus-send --session --type=method_call --dest=org.kde.KWin /Effects org.kde.kwin.Effects.unloadEffect string:maximizeflashguard
dbus-send --session --type=method_call --dest=org.kde.KWin /Effects org.kde.kwin.Effects.loadEffect string:maximizeflashguard
```

## Если всё равно мелькает

Включи журнал: в `~/.local/share/kwin/effects/maximizeflashguard/contents/code/main.js` поменяй `const DEBUG = false;` на `const DEBUG = true;` и перезагрузи эффект двумя командами `dbus-send` из «Обновления». Распахни и восстанови окно, потом посмотри, что происходило:

```
journalctl --user --since "2 min ago" -o cat | grep MFF
```

`OUTSIDE` — кадр, в котором окно вылезало за свой монитор, `CLIP` — эффект его обрезал.

## Как удалить

```
kwriteconfig6 --file kwinrc --group Plugins --key maximizeflashguardEnabled false
kwriteconfig6 --file kwinrc --group Plugins --key maximizeEnabled true
dbus-send --session --type=method_call --dest=org.kde.KWin /Effects org.kde.kwin.Effects.unloadEffect string:maximizeflashguard
dbus-send --session --type=method_call --dest=org.kde.KWin /Effects org.kde.kwin.Effects.loadEffect string:maximize
kpackagetool6 -t KWin/Effect -r maximizeflashguard
```

Вернётся стандартное «Растягивание».

## Лицензия

Эффект основан на коде KWin, поэтому распространяется под GPL-2.0-or-later (текст в `kwin-effects/maximize-flash-guard/LICENSE`), а не под MIT, как остальной репозиторий.
