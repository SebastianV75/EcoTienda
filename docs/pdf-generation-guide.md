# Guía de Configuración - Generación de PDF para Cotizaciones

## Resumen

El PDF de una cotización se genera al descargarlo, siempre con los datos guardados en ese momento. No se guarda una copia: el bucket `quotations` y la columna `pdf_url` ya no se usan y solo conservan archivos anteriores.

Si se regresa a una versión anterior de la app, esa versión vuelve a descargar las copias guardadas, que pueden estar atrasadas. Antes de regresar, vacía la columna para que las genere de nuevo: `update quotations set pdf_url = null;`.

---

## Configuración en Supabase

### 1. Ejecutar el SQL

Ve a **Supabase Dashboard → SQL Editor** y ejecuta el contenido completo de:

```
docs/quotations-schema.sql
```

Este script crea:

- Tabla `company_settings` con datos iniciales de EcoTienda
- Tabla `suppliers` para proveedores
- Tabla `quotations` con campos `quotation_number` y `pdf_url`
- Tabla `quotation_items` para productos
- Políticas RLS para usuarios autenticados

---

## Uso del Sistema

### Crear una Nueva Cotización

1. Navega a `/admin/quotations/new`
2. Selecciona o crea un proveedor
3. Agrega productos indicando piezas y precio unitario
4. Click en **"Guardar cotización"**

**Resultado:**

- Se genera automáticamente un número consecutivo: `EcoCotizacion-001`, `EcoCotizacion-002`, etc.
- El PDF queda disponible para descargarse con los datos guardados
- Se redirige a la página de detalles de la cotización

### Ver Detalles de Cotización

Navega a `/admin/quotations/[id]` para ver:

- Datos del proveedor y cliente
- Tabla de productos
- Totales (subtotal, total)
- Términos y condiciones
- Botón **"Descargar PDF"**

### Descargar PDF

Click en **"Descargar PDF"** en la página de detalles.

El archivo se descarga como: `EcoCotizacion-001.pdf`

---

## Estructura del PDF

El PDF generado incluye:

1. **Encabezado**
   - Logo y datos de EcoTienda (izquierda)
   - Título "Cotización" en cursiva (derecha)
   - Fecha, número de cotización, ID del cliente

2. **Información del Cliente**
   - Datos del proveedor (izquierda)
   - Fecha de validez y preparada por (derecha)

3. **Notas**
   - Comentarios o instrucciones especiales

4. **Tabla Comercial**
   - Vendedor, Número de O/C, Fecha de envío, Envío mediante, Punto F.O.B., Términos

5. **Tabla de Productos**
   - Piezas, Descripción, Precio unitario, Monto

6. **Totales**
   - Subtotal, Total

7. **Pie de Página**
   - Información de contacto
   - "¡GRACIAS POR SU COMPRA!"

---

## Personalización

### Modificar Datos de la Compañía

Edita la tabla `company_settings` en Supabase:

```sql
UPDATE company_settings SET
  company_name = 'Tu Empresa',
  slogan = 'Tu eslogan',
  address = 'Tu dirección',
  city = 'Tu ciudad',
  state = 'Tu estado',
  zip_code = 'Tu CP',
  phone = 'Tu teléfono',
  email = 'tu@email.com',
  contact_name = 'Nombre de contacto',
  payment_terms_days = 30
WHERE id = (SELECT id FROM company_settings LIMIT 1);
```

### Modificar Estilos del PDF

Edita el archivo:

```
src/features/quotations/pdf/pdf-styles.ts
```

Puedes cambiar:

- Colores (paleta azul institucional)
- Tamaños de fuente
- Espaciados
- Bordes

---

## Solución de Problemas

### El PDF no se genera

**Causa:** No se pudieron leer la cotización o sus productos. La cotización no cambia y no se descarga ningún archivo.

**Solución:**

1. Intenta de nuevo
2. Revisa que la cotización se abra en su página de detalle

### Error "No se pudo cargar la cotización"

**Causa:** El ID de cotización no existe o no tienes permisos.

**Solución:**

1. Verifica que estés autenticado como admin
2. Verifica que el ID de cotización sea correcto
3. Revisa la tabla `quotations` en Supabase

---

## Archivos Creados

```
src/
├── types/
│   └── quotation.ts                       # Tipos actualizados
├── features/
│   └── quotations/
│       ├── pdf/
│       │   ├── pdf-styles.ts              # Estilos y colores
│       │   ├── pdf-header.tsx             # Encabezado
│       │   ├── pdf-client-info.tsx        # Info cliente
│       │   ├── pdf-notes.tsx              # Notas
│       │   ├── pdf-commercial-table.tsx   # Tabla comercial
│       │   ├── pdf-products-table.tsx     # Tabla productos
│       │   ├── pdf-totals.tsx             # Totales
│       │   ├── pdf-footer.tsx             # Pie de página
│       │   └── quotation-pdf.tsx          # Documento PDF
│       ├── quotation-number.ts            # Generador de números
│       ├── pdf-generator.tsx              # Servicio de generación
│       └── actions.ts                     # Server actions actualizado
└── app/
    ├── api/
    │   └── quotations/
    │       └── [id]/
    │           └── pdf/
    │               └── route.ts           # API descarga PDF
    └── admin/
        └── quotations/
            └── [id]/
                └── page.tsx               # Página de detalles
```

---

## Próximos Pasos

1. **Enviar por Email:** Integrar envío automático de PDF por correo
2. **Firmas Digitales:** Agregar campo de firma en el PDF
3. **Marca de Agua:** Agregar marca de agua "BORRADOR" hasta que se confirme
4. **Multi-página:** Soporte para cotizaciones con muchos productos

---

## Soporte

Si encuentras problemas:

1. Revisa los logs del servidor (`pnpm dev`)
2. Verifica la consola del navegador
3. Si el detalle muestra "No se pudo generar el PDF", comprueba que la cotización y sus productos se puedan leer
