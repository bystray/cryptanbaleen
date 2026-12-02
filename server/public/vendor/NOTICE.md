# walletconnect.js

Portions © 2025 Reown, Inc. All Rights Reserved

Собранный без изменения исходного кода @walletconnect/ethereum-provider 2.26.1 из реестра npm. Лицензия Reown — walletconnect-LICENSE.md (пакеты: @walletconnect/core@2.26.1, @walletconnect/ethereum-provider@2.26.1, @walletconnect/sign-client@2.26.1, @walletconnect/types@2.26.1, @walletconnect/universal-provider@2.26.1, @walletconnect/utils@2.26.1). Тексты лицензий остальных пакетов — third-party-licenses.txt.

Пересборка (в пустой папке вне проекта):

    npm install --ignore-scripts @walletconnect/ethereum-provider@2.26.1 esbuild@0.28.2
    echo 'export { EthereumProvider } from "@walletconnect/ethereum-provider";' > entry.js
    npx esbuild entry.js --bundle --format=esm --platform=browser --target=safari15 --minify --legal-comments=eof --define:process.env.NODE_ENV='"production"' --define:global=globalThis --external:@reown/appkit --external:'@reown/appkit/*' --outfile=walletconnect.js

Окно подключения Reown AppKit в сборку не входит: сайт показывает свои ссылки на кошельки.

# qrcode.mjs

QR Code Generator for JavaScript 2.0.4 (qrcode-generator), Copyright (c) 2009 Kazuhiko Arase, лицензия MIT (текст ссылки в шапке файла). Файл dist/qrcode.mjs из реестра npm без изменений; рисует QR-код ссылки подключения WalletConnect в окне входа.
