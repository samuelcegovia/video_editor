# 🤝 Cómo contribuir

¡Gracias por querer mejorar el **Editor de Video**!

## Flujo recomendado

1. Abre un *issue* describiendo el bug o la mejora (si es grande, coméntala antes).
2. Haz *fork* del repositorio y crea una rama: `git checkout -b mejora/mi-cambio`.
3. Haz tus cambios siguiendo el estilo del proyecto (ver abajo).
4. Envía un **pull request** al repositorio oficial:
   `https://github.com/samuelcegovia/video_editor`

## Norma del proyecto: comparte tus mejoras

Este proyecto nació para ser útil a la comunidad. Si mejoras o corriges
algo, **compártelo con el autor original**: mediante pull request (preferido)
o escribiendo a **samuel.cegovia@gmail.com**.

Recuerda además que la licencia **GPLv3 ya te obliga legalmente** a publicar
el código fuente de cualquier versión que distribuyas, bajo la misma licencia.

## Atribución (obligatoria · GPLv3 §7(b))

Toda copia, versión modificada o proyecto derivado debe conservar, en el
código fuente y en los avisos legales visibles de la interfaz (por ejemplo,
el diálogo «About»), el texto:

> «Proyecto Original creado por Samuel A. Cegovia C.»

No elimines ni sustituyas esa atribución; puedes añadir la tuya propia
como contribuidor.

## Estilo de código

- **JS vanilla por módulos ES**: cada módulo expone `init*()`; nada de
  lógica en el top-level (evita problemas con imports circulares).
- Comentarios en **español**, claros y orientados a mejoras futuras.
- PHP con `declare(strict_types=1)`; errores al log `error.txt`.
- Sin frameworks ni dependencias externas: ese es el espíritu del proyecto.

Al enviar un pull request aceptas que tu contribución se distribuya bajo
la licencia GPLv3 del proyecto (con su término de atribución).