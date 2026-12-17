import { widgetHtml as baseHtml } from './widget-a-only-isolated.js';
import { withDescriptiveTopic } from './widget-descriptive-topic-candidate.js';
import { withOpenOrigin } from './widget-open-origin.js';
export * from './widget-a-only-isolated.js';
export function widgetHtml(){ return withOpenOrigin(withDescriptiveTopic(baseHtml())); }
