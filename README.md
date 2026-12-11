# Snowfall Effect

HTML-страница с анимацией снегопада для использования в OBS.

## Использование в OBS

1. Добавьте источник **Browser**
2. Вставьте в поле **URL** ссылку на снегопад — [https://bronekot.github.io/snow/snow.html](https://bronekot.github.io/snow/snow.html). Для работы без интернета включите **Local file** и выберите скачанный `snow.html`.
3. Настройте размер источника (Width/Height)
4. Установите **Custom CSS** (опционально):
   ```css
   body { background: transparent !important; }
   ```

## Настройка

Параметры можно передать в ссылке, например [снегопад с `count=100` и `maxWind=5`](https://bronekot.github.io/snow/snow.html?count=100&maxWind=5).

- `count` — количество снежинок
- `maxWind` — максимальная сила ветра
