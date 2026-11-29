const MEDIA_FIELDS = new Set(['imagen', 'imagenGrande', 'archivo', 'poster']);

export function mediaReferences(content) {
  const keys = new Set();
  function visit(value, field = '') {
    if (Array.isArray(value)) value.forEach(item => visit(item));
    else if (value && typeof value === 'object') Object.entries(value).forEach(([key, item]) => visit(item, key));
    else if (MEDIA_FIELDS.has(field) && typeof value === 'string') keys.add(value);
  }
  visit(content);
  return [...keys];
}

export function uploadedMediaKeys(content) {
  return mediaReferences(content).filter(key => key.startsWith('uploads/'));
}
