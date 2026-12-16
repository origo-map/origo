import { ImageArcGISRest, ImageWMS } from 'ol/source';
import TileArcGISRest from 'ol/source/TileArcGISRest';

const setUrlParam = (url, name, value) => {
  if (!url) {
    return null;
  }
  const encodedValue = encodeURIComponent(value);
  const hashIndex = url.indexOf('#');
  const hash = hashIndex >= 0 ? url.substring(hashIndex) : '';
  const urlWithoutHash = hashIndex >= 0 ? url.substring(0, hashIndex) : url;
  const separator = urlWithoutHash.includes('?') ? '&' : '?';
  const paramRegex = new RegExp(`([?&])${name}=[^&#]*`, 'i');
  if (paramRegex.test(urlWithoutHash)) {
    return `${urlWithoutHash.replace(paramRegex, `$1${name}=${encodedValue}`)}${hash}`;
  }
  return `${urlWithoutHash}${separator}${name}=${encodedValue}${hash}`;
};

/**
 * Adds QGIS-specific parameters to a GetLegendGraphic URL.
 *
 * @param {string|null} url Legend URL to update.
 * @param {string} format Legend format.
 * @returns {string|null} Updated legend URL.
 */
export const addQGISLegendParams = (url, format) => {
  let legendUrl = setUrlParam(url, 'FORMAT', format);
  if (format === 'application/json') {
    legendUrl = setUrlParam(legendUrl, 'SHOWRULEDETAILS', 'TRUE');
  }
  return legendUrl;
};

/**
 * Gets the first configured service URL from a layer source.
 *
 * @param {ol/layer/Base} layer OpenLayers layer.
 * @returns {string|null} Source URL or null when unavailable.
 */
export const getLegendSourceUrl = (layer) => {
  const source = layer?.getSource();
  if (!source) {
    return null;
  }
  if ((source instanceof ImageWMS || source instanceof ImageArcGISRest) && typeof source.getUrl === 'function') {
    return source.getUrl();
  }
  if (typeof source.getUrls === 'function') {
    const urls = source.getUrls();
    return urls?.[0] || null;
  }
  return null;
};

/**
 * Determines the map-server implementation backing a legend layer.
 *
 * @param {ol/layer/Base} layer OpenLayers layer.
 * @param {object} viewer Origo viewer.
 * @returns {"Geoserver"| "QGIS"| "ArcGIS"| "Unknown source type"} Server type.
 */
export const getLegendServerType = (layer, viewer) => {
  const mapSource = viewer?.getMapSource?.() || {};
  const sourceName = layer?.get('sourceName');
  const configuredType = mapSource[sourceName]?.type;
  const source = layer?.getSource();
  const url = getLegendSourceUrl(layer);

  if (typeof configuredType === 'string') {
    const normalizedType = configuredType.toLowerCase();
    if (normalizedType === 'geoserver') {
      return 'Geoserver';
    }
    if (normalizedType === 'qgis') {
      return 'QGIS';
    }
    if (normalizedType === 'arcgis') {
      return 'ArcGIS';
    }
  }

  const lowerUrl = url?.toLowerCase() || '';
  if (lowerUrl.includes('geoserver')) {
    return 'Geoserver';
  }
  if (lowerUrl.includes('qgis')) {
    return 'QGIS';
  }
  if (source instanceof TileArcGISRest
    || source instanceof ImageArcGISRest
    || lowerUrl.includes('/arcgis/')
    || lowerUrl.includes('/mapserver')) {
    return 'ArcGIS';
  }
  if (layer?.getProperties().type === 'AGS_MAP') {
    return 'ArcGIS';
  }
  return 'Unknown source type';
};

/**
 * Creates a basic WMS GetLegendGraphic request URL.
 *
 * @param {string|null} url WMS service URL.
 * @param {string} layerName WMS layer name.
 * @param {string} format Requested legend format.
 * @param {object} extraParams Additional WMS legend parameters.
 * @returns {string} GetLegendGraphic URL.
 */
export const createWMSLegendUrl = (url, layerName, format, extraParams = {}) => {
  let legendUrl = `${url || ''}?`;
  if (url?.includes('?')) {
    legendUrl = `${url}&`;
  }
  const params = new URLSearchParams({
    SERVICE: 'WMS',
    LAYER: layerName,
    FORMAT: format,
    VERSION: '1.1.1',
    REQUEST: 'GetLegendGraphic',
    SCALE: '401',
    LEGEND_OPTIONS: 'dpi:300',
    ...extraParams
  });
  return `${legendUrl}${params.toString()}`;
};

/**
 * Gets an image or JSON legend URL for a WMS layer.
 *
 * @param {ol/layer/Base} layer OpenLayers WMS layer.
 * @param {object} viewer Origo viewer.
 * @param {string} format Requested legend format.
 * @returns {string|null} Legend URL.
 */
export const getWMSLegendUrl = (layer, viewer, format = 'image/png') => {
  const style = viewer.getStyle(layer.get('styleName'));
  if (style?.[0]?.[0]?.icon?.src) {
    const iconUrl = setUrlParam(style[0][0].icon.src, 'FORMAT', format);
    return getLegendServerType(layer, viewer) === 'QGIS'
      ? addQGISLegendParams(iconUrl, format)
      : iconUrl;
  }
  const source = layer.getSource();
  if (typeof source?.getLegendUrl === 'function') {
    const legendUrl = source.getLegendUrl(undefined, { FORMAT: format });
    return getLegendServerType(layer, viewer) === 'QGIS'
      ? addQGISLegendParams(legendUrl, format)
      : legendUrl;
  }
  const legendUrl = createWMSLegendUrl(getLegendSourceUrl(layer), layer.get('name'), format);
  return getLegendServerType(layer, viewer) === 'QGIS'
    ? addQGISLegendParams(legendUrl, format)
    : legendUrl;
};

/**
 * Converts an ArcGIS WMS service URL to its REST MapServer URL.
 *
 * @param {string|null} url ArcGIS WMS or REST URL.
 * @returns {string|null} REST MapServer URL.
 */
export const getArcGISMapServerUrl = (url) => {
  if (!url) {
    return null;
  }
  let mapServerUrl = url.split('?')[0].replace(/\/WMSServer\/?$/i, '');
  mapServerUrl = mapServerUrl.replace(/\/arcgis\/services\//i, '/arcgis/rest/services/');
  if (!/\/MapServer\/?$/i.test(mapServerUrl)) {
    mapServerUrl = `${mapServerUrl.replace(/\/+$/, '')}/MapServer`;
  }
  return mapServerUrl;
};

/**
 * Creates an ArcGIS MapServer legend request URL.
 *
 * @param {ol/layer/Base} layer OpenLayers ArcGIS or WMS layer.
 * @param {number} dpi Requested legend DPI.
 * @returns {string|null} ArcGIS legend URL.
 */
export const getArcGISLegendUrl = (layer, dpi = 150) => {
  const mapServerUrl = getArcGISMapServerUrl(getLegendSourceUrl(layer));
  return mapServerUrl ? `${mapServerUrl}/legend?f=json&dpi=${dpi}` : null;
};

/**
 * Fetches and parses a legend JSON response.
 *
 * @param {string|null} url Request URL.
 * @returns {Promise<object|null>} Parsed response or null on failure.
 */
export const fetchLegendJSON = async (url) => {
  if (!url) {
    return null;
  }
  try {
    const response = await fetch(url);
    if (!response.ok) {
      return null;
    }
    return await response.json();
  } catch (error) {
    console.warn(error);
    return null;
  }
};

/**
 * Fetches the ArcGIS Legend Map Service response.
 *
 * @param {ol/layer/Base} layer OpenLayers ArcGIS or WMS layer.
 * @param {number} dpi Requested legend DPI.
 * @returns {Promise<object|null>} ArcGIS legend response.
 */
export const getArcGISLegendJSON = async (layer, dpi = 150) => fetchLegendJSON(getArcGISLegendUrl(layer, dpi));

/**
 * Resolves an ArcGIS WMS layer name or ID to REST MapServer metadata.
 *
 * @param {ol/layer/Base} layer OpenLayers ArcGIS or WMS layer.
 * @returns {Promise<{id: string|number, metadata: object}|null>} Resolved layer metadata.
 */
export const getArcGISLayerMetadata = async (layer) => {
  const mapServerUrl = getArcGISMapServerUrl(getLegendSourceUrl(layer));
  if (!mapServerUrl) {
    return null;
  }
  const mapMetadata = await fetchLegendJSON(`${mapServerUrl}?f=json`);
  const configuredId = layer.get('id');
  const title = layer.get('title');
  const name = layer.get('name');
  const normalize = value => String(value || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  const wantedNames = [title, name].map(normalize).filter(Boolean);
  let resolvedId = configuredId;
  if (Array.isArray(mapMetadata?.layers)) {
    const resolvedLayer = mapMetadata.layers.find((mapLayer) => {
      const mapName = normalize(mapLayer.name);
      return wantedNames.some(wantedName => wantedName === mapName
        || wantedName.includes(mapName)
        || mapName.includes(wantedName));
    });
    if (resolvedLayer) {
      resolvedId = resolvedLayer.id;
    }
  }
  if (resolvedId === undefined || resolvedId === null) {
    return null;
  }
  const metadata = await fetchLegendJSON(`${mapServerUrl}/${resolvedId}?f=json`);
  return metadata ? { id: resolvedId, metadata } : null;
};

const getRuleValue = (rule, names) => names.reduce((value, name) => {
  if (value !== undefined) {
    return value;
  }
  return rule[name];
}, undefined);

const getRuleIconUrl = (rule, legendUrl, legendLayerName, index) => {
  const explicitIcon = getRuleValue(rule, ['icon', 'iconUrl', 'symbolUrl', 'url']);
  if (typeof explicitIcon === 'string') {
    if (explicitIcon.startsWith('http') || explicitIcon.startsWith('data:')) {
      return explicitIcon;
    }
    if (/^[A-Za-z0-9+/=\r\n]+$/.test(explicitIcon)) {
      return `data:image/png;base64,${explicitIcon}`;
    }
    return explicitIcon;
  }
  if (explicitIcon && typeof explicitIcon === 'object') {
    const iconUrl = explicitIcon.src || explicitIcon.url;
    if (typeof iconUrl === 'string') {
      return iconUrl;
    }
  }
  const name = getRuleValue(rule, ['name', 'rule', 'id']) || index + 1;
  let iconUrl = setUrlParam(legendUrl, 'FORMAT', 'image/png');
  iconUrl = setUrlParam(iconUrl, 'LAYER', legendLayerName);
  iconUrl = setUrlParam(iconUrl, 'RULE', String(name));
  return iconUrl;
};

/**
 * Normalizes GeoServer and QGIS legend JSON responses to a common rule shape.
 *
 * @param {object} json WMS legend JSON.
 * @param {string|null} legendUrl Base image legend URL.
 * @returns {Array<{layerName: string, rules: object[]}>} Normalized legend structure.
 */
export const normalizeWMSLegendJSON = (json, legendUrl) => {
  if (Array.isArray(json?.nodes)) {
    const legends = [];
    const collectNodes = (nodes, parentTitle) => {
      nodes.forEach(node => {
        if (node.type === 'layer' && Array.isArray(node.symbols)) {
          legends.push({
            layerName: node.title || node.name || parentTitle,
            rules: node.symbols.map((symbol, index) => {
              const name = getRuleValue(symbol, ['name', 'rule', 'id']) || String(index);
              const label = getRuleValue(symbol, ['title', 'label', 'name']) || name;
              const filter = getRuleValue(symbol, ['rule', 'filter', 'Filter', 'expression', 'filterExpression']);
              const elseFilter = false;
              return {
                name: String(name),
                label: String(label),
                filter: typeof filter === 'string' ? filter : undefined,
                elseFilter,
                toggleable: true,
                visible: getRuleValue(symbol, ['visible']) !== false,
                image: {
                  src: getRuleIconUrl(symbol, legendUrl, node.title, index)
                }
              };
            })
          });
        }
        if (Array.isArray(node.nodes)) {
          collectNodes(node.nodes, node.title || parentTitle);
        }
      });
    };
    collectNodes(json.nodes, json.title);
    return legends;
  }

  const rawLegends = json?.Legend || json?.legend;
  if (!Array.isArray(rawLegends)) {
    return [];
  }
  return rawLegends.map((legend, legendIndex) => {
    const layerName = getRuleValue(legend, ['layerName', 'layerTitle', 'name']) || String(legendIndex);
    const rawRules = Array.isArray(legend.rules) ? legend.rules : [];
    const rules = rawRules.map((rule, index) => {
      const name = getRuleValue(rule, ['name', 'rule', 'id']) || String(index);
      const label = getRuleValue(rule, ['title', 'label', 'name']) || name;
      const filter = getRuleValue(rule, ['filter', 'Filter', 'expression', 'filterExpression']);
      const elseFilter = getRuleValue(rule, ['ElseFilter', 'elseFilter']) === true
        || getRuleValue(rule, ['ElseFilter', 'elseFilter']) === 'true';
      return {
        name: String(name),
        label: String(label),
        filter: typeof filter === 'string' ? filter : undefined,
        elseFilter,
        toggleable: typeof filter === 'string' || elseFilter,
        visible: getRuleValue(rule, ['visible']) !== false,
        image: {
          src: getRuleIconUrl(rule, legendUrl, layerName, index)
        }
      };
    });
    return { layerName, rules };
  });
};

const getArcGISRuleIcon = (rule, mapServerUrl, legendLayerId) => {
  if (rule.imageData) {
    return `data:${rule.contentType};base64,${rule.imageData}`;
  }
  if (rule.url?.startsWith('http')) {
    return rule.url;
  }
  if (rule.url) {
    return `${mapServerUrl}/${legendLayerId}/images/${rule.url}`;
  }
  return '';
};

/**
 * Fetches and normalizes thematic legend rules for ArcGIS or WMS services.
 *
 * @param {ol/layer/Base} layer OpenLayers thematic layer.
 * @param {object} viewer Origo viewer.
 * @param {object} src Stored legend source data.
 * @returns {Promise<Array<{layerName: string, rules: object[]}>|null>} Normalized thematic legends.
 */
export const getThematicLegend = async (layer, viewer, src) => {
  const serverType = getLegendServerType(layer, viewer);
  if (serverType === 'ArcGIS') {
    const [json, resolvedMetadata] = await Promise.all([
      getArcGISLegendJSON(layer),
      getArcGISLayerMetadata(layer)
    ]);
    if (!json?.layers) {
      return [];
    }
    const configuredId = layer.get('id');
    const resolvedId = resolvedMetadata?.id ?? configuredId;
    const legendLayer = json.layers.find((item) => String(item.layerId) === String(resolvedId))
      || json.layers.find((item) => item.layerName === layer.get('title') || item.layerName === layer.get('name'))
      || json.layers.find((item) => String(item.layerId) === String(configuredId) || item.layerName === configuredId);
    if (!legendLayer) {
      return [];
    }
    const mapServerUrl = getArcGISMapServerUrl(getLegendSourceUrl(layer));
    const metadata = resolvedMetadata?.metadata;
    const renderer = metadata?.drawingInfo?.renderer;
    const field = renderer?.field1 || renderer?.field || null;
    const uniqueValueInfos = renderer?.uniqueValueInfos || [];
    return [{
      layerName: legendLayer.layerName,
      rules: legendLayer.legend.map((rule, index) => {
        const value = rule.values?.[0] ?? rule.label ?? String(index);
        const uniqueValue = uniqueValueInfos.find((info) => String(info.value) === String(value)
          || String(info.label) === String(value));
        const ruleValue = uniqueValue?.value ?? value;
        const ruleLabel = uniqueValue?.label || rule.label || String(ruleValue);
        return {
          name: String(ruleValue),
          label: ruleLabel,
          field,
          value: ruleValue,
          filter: field ? `${field}='${String(ruleValue).replace(/'/g, "''")}'` : undefined,
          elseFilter: false,
          toggleable: Boolean(field),
          visible: true,
          image: {
            src: getArcGISRuleIcon(rule, mapServerUrl, legendLayer.layerId)
          }
        };
      })
    }];
  }

  let legendUrl = src?.icon?.json || getWMSLegendUrl(layer, viewer, 'application/json');
  if (serverType === 'QGIS') {
    legendUrl = addQGISLegendParams(legendUrl, 'application/json');
  }
  const json = await fetchLegendJSON(legendUrl);
  if (!json) {
    return null;
  }
  return normalizeWMSLegendJSON(json, getWMSLegendUrl(layer, viewer, 'image/png'));
};

/**
 * Builds the complement filter used by an else rule.
 *
 * @param {object[]} thematicArr Normalized thematic rules.
 * @returns {string} Else-rule filter expression.
 */
export const getElseFilter = (thematicArr) => {
  const filters = thematicArr
    .filter(theme => !theme.elseFilter && typeof theme.filter === 'string')
    .map(theme => `(${theme.filter.replace(/^\s*\[(.*)\]\s*$/, '$1')})`);
  if (filters.length === 0) {
    return 'INCLUDE';
  }
  return `NOT (${filters.join(' OR ')})`;
};

/**
 * Applies the active thematic-rule state to a WMS or ArcGIS layer.
 *
 * @param {ol/layer/Base} layer OpenLayers thematic layer.
 * @param {object} viewer Origo viewer.
 * @param {object[]} styleOverride Optional style state to use instead of viewer state.
 * @returns {boolean} Whether a supported thematic filter was applied.
 */
export const updateThematicLayer = (layer, viewer, styleOverride) => {
  const styleName = layer.get('styleName');
  const style = styleOverride || viewer.getStyle(styleName);
  if (!style?.[0]?.thematic) {
    return false;
  }
  const thematicArr = style[0].thematic;
  const serverType = getLegendServerType(layer, viewer);
  if (serverType === 'ArcGIS') {
    const source = layer.getSource();
    if (!source || typeof source.updateParams !== 'function') {
      return false;
    }
    const sourceParams = source.getParams?.() || {};
    const sourceLayers = sourceParams.LAYERS;
    const wmsLayerName = Array.isArray(sourceLayers)
      ? sourceLayers[0]
      : String(sourceLayers || layer.get('id') || layer.get('name')).split(',')[0];
    const visibleThemes = thematicArr.filter(theme => theme.visible !== false);
    if (visibleThemes.length === thematicArr.length) {
      source.updateParams({ layerDefs: null });
      if (typeof source.refresh === 'function') {
        source.refresh();
      }
      return true;
    }
    if (visibleThemes.length === 0) {
      const field = thematicArr.find(theme => theme.field)?.field;
      const layerDefs = field
        ? { [wmsLayerName]: `${field} is null AND ${field} is not null` }
        : { [wmsLayerName]: '1=0' };
      source.updateParams({ layerDefs: JSON.stringify(layerDefs) });
    } else {
      const filterExpressions = visibleThemes
        .filter(theme => typeof theme.field === 'string' && theme.value !== undefined)
        .map(theme => {
          const value = String(theme.value).replace(/'/g, "''");
          return `${theme.field}='${value}'`;
        });
      const layerDefs = filterExpressions.length
        ? { [wmsLayerName]: filterExpressions.join(' OR ') }
        : { [wmsLayerName]: '1=0' };
      source.updateParams({ layerDefs: JSON.stringify(layerDefs) });
    }
    if (typeof source.refresh === 'function') {
      source.refresh();
    }
    return true;
  }

  const filterParam = serverType === 'QGIS' ? 'FILTER' : 'CQL_FILTER';
  if (!thematicArr.some(theme => theme.visible === false)) {
    layer.getSource().updateParams({ [filterParam]: null });
    if (serverType === 'QGIS' && typeof layer.getSource().refresh === 'function') {
      layer.getSource().refresh();
    }
    return true;
  }

  let filterStr = '';
  thematicArr.forEach(theme => {
    if (theme.visible) {
      filterStr += filterStr === '' ? '' : ' OR ';
      if (theme.elseFilter) {
        filterStr += getElseFilter(thematicArr);
      } else if (typeof theme.filter === 'string') {
        filterStr += theme.filter;
      }
    }
  });
  if (filterStr === '') {
    filterStr = serverType === 'QGIS' ? '1 = 0' : "IN ('')";
  }
  if (serverType === 'QGIS') {
    const sourceParams = layer.getSource().getParams();
    const sourceLayers = sourceParams?.LAYERS;
    const layerName = Array.isArray(sourceLayers)
      ? sourceLayers[0]
      : String(sourceLayers || layer.get('id') || layer.get('name')).split(',')[0];
    layer.getSource().updateParams({ FILTER: `${layerName}:${filterStr}` });
    if (typeof layer.getSource().refresh === 'function') {
      layer.getSource().refresh();
    }
  } else {
    layer.getSource().updateParams({ [filterParam]: filterStr });
  }
  return true;
};
