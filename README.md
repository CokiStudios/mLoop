# mLoop: Blocks and mLIDE

Program a Raspberry Pi Pico with MicroLoop. / Programa una Raspberry Pi Pico con MicroLoop.

## Windows

- **mLIDE**: download `mLIDE-Setup.exe` from [Releases](../../releases) and run it (or use the `.zip` without installing). It is not signed, so Windows asks the first time.
- **mLoop Blocks**: open <https://edu.cokistudios.com/blocks/> in Chrome or Edge. To run it from this copy: `python serve-blocks.py`.

## En español

- **mLIDE**: descarga `mLIDE-Setup.exe` en [Releases](../../releases) y ábrelo (o usa el `.zip` sin instalar). No está firmado, así que Windows pregunta la primera vez.
- **mLoop Blocks**: abre <https://edu.cokistudios.com/blocks/> en Chrome o Edge. Para usar esta copia: `python serve-blocks.py`.

## Pico

`blocks/mloop.uf2` is the MicroLoop firmware: hold BOOTSEL, plug the Pico and copy it to the drive.
`blocks/mloop.uf2` es el firmware: mantén BOOTSEL, conecta la Pico y copia el archivo a la unidad.

The Windows app does not do Wireless SeriaLink (Bluetooth) yet; Blocks does.
La app de Windows todavía no usa Wireless SeriaLink (Bluetooth); Blocks sí.
