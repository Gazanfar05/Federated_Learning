const UI = (() => {
  // Pure HTML fragment builders shared by portal render functions.
  /**
   * Render a status label with a mapped visual tone.
   * @param {string} status Label from application or API state.
   * @param {string} tone Explicit semantic tone, with status-derived fallback.
   * @returns {string} Badge HTML inserted by section renderers.
   */
  function statusBadge(status, tone = 'neutral') {
    const map = {
      healthy: 'success',
      connected: 'success',
      available: 'success',
      warning: 'warning',
      pending: 'warning',
      unavailable: 'danger',
      error: 'danger',
      neutral: 'neutral',
    };

    const color = map[tone] || map[status?.toLowerCase?.()] || 'neutral';
    return `<span class="status-badge ${color}">${status}</span>`;
  }

  /**
   * Render one label/value pair for a portal information panel.
   * @param {string} label Field name supplied by the renderer.
   * @param {*} value Display value supplied by current portal state.
   * @param {boolean} muted Whether to apply the muted presentation class.
   * @returns {string} Row HTML for insertion into a section.
   */
  function infoRow(label, value, muted = false) {
    return `
      <div class="info-row ${muted ? 'muted' : ''}">
        <span class="label">${label}</span>
        <strong class="value">${value}</strong>
      </div>
    `;
  }

  /**
   * Render a placeholder when a section has no current data.
   * @param {string} message Primary empty-state text from the caller.
   * @param {string} detail Optional explanatory text.
   * @returns {string} Empty-state HTML for the relevant panel.
   */
  function emptyState(message, detail = '') {
    return `
      <div class="empty-state">
        <div class="empty-icon">—</div>
        <h4>${message}</h4>
        ${detail ? `<p>${detail}</p>` : ''}
      </div>
    `;
  }

  /**
   * Render one activity event with status and a formatted timestamp.
   * @param {object} item Event from portal state or monitoring API.
   * @returns {string} Timeline item HTML; callers join items into a list.
   */
  function timelineItem(item) {
    const status = item.status || 'UNKNOWN';
    const tone = status.toLowerCase().includes('error') || status.toLowerCase().includes('failed') ? 'danger' :
      status.toLowerCase().includes('success') || status.toLowerCase().includes('completed') ? 'success' : 'neutral';

    return `
      <div class="timeline-item">
        <div class="timeline-dot ${tone}"></div>
        <div class="timeline-content">
          <div class="timeline-header">
            <strong>${HospitalApi.safeText(item.title || 'Activity')}</strong>
            ${statusBadge(status, tone)}
          </div>
          <p>${HospitalApi.safeText(item.description || 'No description provided.')}</p>
          <time>${HospitalApi.timestampLabel(item.timestamp || item.created_at || item.time)}</time>
        </div>
      </div>
    `;
  }

  return {
    statusBadge,
    infoRow,
    emptyState,
    timelineItem,
  };
})();
