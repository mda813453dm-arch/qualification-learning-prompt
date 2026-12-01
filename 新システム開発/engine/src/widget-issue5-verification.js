// Isolated fixture, never publish this test URI.
import { widgetHtml as render } from './widget-descriptive-topic-candidate.js';
import { WIDGET_VERSION as RELEASE } from './widget-v211.js';
export { WIDGET_MIME, PREPARED_LESSONS } from './widget-v211.js';
export const WIDGET_URI = 'ui://qlp/question-v9211.html';
export const WIDGET_VERSION = '2026-12-01.9211';
export function widgetHtml(){return render().replaceAll(RELEASE,WIDGET_VERSION);}
