const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ESC[c]);

// Escapa tudo primeiro; só depois aplica *ação*, **ênfase** e "fala".
export const format = s => esc(s)
  .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
  .replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
  .replace(/&quot;([^\n]*?)&quot;/g, '<q>$1</q>')
  .replace(/“([^”\n]*)”/g, '<q>$1</q>')
  .replace(/\n/g, '<br>');
