import { Component } from '../../ui';
import { isHidden, renderSvgIcon } from '../../utils/legendmaker';
import {
  getArcGISLegendJSON,
  getArcGISLayerMetadata,
  getArcGISMapServerUrl,
  getLegendSourceUrl,
  getLegendServerType,
  getThematicLegend,
  getWMSLegendUrl
} from '../../utils/legendservice';

/**
 * More information: https://developers.arcgis.com/rest/services-reference/enterprise/legend-map-service-.htm
 *
 * @typedef {{
 *   layers: {
 *     layerId: string,
 *     layerName: string,
 *     layerType: string,
 *     minScale: number,
 *     maxScale: number,
 *     legend: {
 *       label: string,
 *       url: string,
 *       imageData: string,
 *       contentType: string,
 *       height: number,
 *       width: number,
 *       values: string[]
 *     }[]
 *   }[]
 * }} ArcGISLegendResponse
 */

/**
 * @param {{layer: Layer, viewer: Viewer}} options
 * @returns {string}
 */
const LayerRow = function LayerRow(options) {
  const {
    layer,
    viewer
  } = options;

  /**
   * @param {string} title
   * @param {string[]} children
   * @returns {string}
   */
  const getTitleWithChildren = (title, children) => `
    <div class="flex row">
      <div class="padding-x-small grow no-select overflow-hidden">${title}</div>
    </div>
    <div class="padding-left">
      <ul>${children.join('\n')}</ul>
    </div>`;

  /**
   * @param {string} title
   * @param {string} icon
   * @returns {string}
   */
  const getTitleWithIcon = (title, icon) => `
    <div class="flex row">
      <div class="grey-lightest round compact icon-small light relative no-shrink legend-icon" style="height: 1.5rem; width: 1.5rem;">
        <span class="icon">
          ${icon}
        </span>
      </div>
      <div class="padding-x-small grow no-select overflow-hidden">${title}</div>
    </div>`;

  /**
   * @param {string} title
   * @param {string} icon
   * @param {boolean} iconLink
   * @returns {string}
   */
  const getListItem = (title, icon, iconLink = false) => {
    const iconElement = iconLink ? `<img src="${icon}" style="width:100%;height:100%;object-fit:contain;" title="" alt="${title}"/>` : icon;
    return `
      <li class="flex row align-center padding-left padding-right item">
        <div class="flex column">
          <div class="flex row">
            <div class="grey-lightest round compact icon-small light relative no-shrink legend-icon" style="height: 1.5rem; width: 1.5rem;">
              ${iconElement}
            </div>
            <div class="padding-left-small grow no-select overflow-hidden">${title}</div>
          </div>
        </div>
      </li>`;
  };

  const getStyleIcon = (style) => {
    const styleIcon = renderSvgIcon(style, { opacity: 100 });
    if (styleIcon.includes('<svg')) {
      return styleIcon.replaceAll('24px', '100%');
    }
    return styleIcon.replaceAll('style=""', 'style="height:100%;"');
  };

  const getStyleContent = (title, style) => {
    if (style.length < 2) {
      return getTitleWithIcon(title, getStyleIcon(style[0]));
    }

    const hasThematicStyle = (layer.get('thematicStyling') === true);
    const children = style.map((thisStyle, index) => {
      if (!(isHidden(thisStyle))) {
        if ((!(hasThematicStyle)) || (!(thisStyle[0]?.visible === false))) {
          const styleIcon = getStyleIcon(thisStyle);
          const rowTitle = thisStyle[0].label ? thisStyle[0].label : index + 1;
          return getListItem(rowTitle, styleIcon);
        }
      }
      return '';
    });
    return getTitleWithChildren(title, children);
  };

  /**
   * Return the HTML for a legend based for a WMS layer
   *
   * @param {string} title
   * @returns {Promise<string>}
   */
  const getWMSJSONContent = async (title) => {
    const getLegendGraphicUrl = getWMSLegendUrl(layer, viewer, 'image/png');
    const style = viewer.getStyle(layer.get('styleName'));
    const src = style?.[0]?.[0]?.icon;
    const legends = await getThematicLegend(layer, viewer, { icon: src });

    if (!legends || legends.every(legend => legend.rules.length === 0)) {
      return `
        <div class="flex row">
          <div class="padding-x-small grow no-select overflow-hidden">${title}</div>
        </div>
        <div class="padding-left">
          <img src="${getLegendGraphicUrl}" alt="${title}" />
        </div>`;
    }
    if (legends.length === 1 && legends[0].rules.length <= 1) {
      const icon = `<img class="cover" src="${getLegendGraphicUrl}"  alt="${title}"/>`;
      return getTitleWithIcon(title, icon);
    }

    const thematicStyle = (layer.get('thematicStyling') === true) ? viewer.getStyle(layer.get('styleName')) : undefined;
    const rules = [];
    let index = 0;
    legends.forEach(currLayer => {
      currLayer.rules.forEach(currRule => {
        if (!(layer.get('thematicStyling')) || thematicStyle[0]?.thematic[index]?.visible) {
          const rowTitle = currRule.label || index + 1;
          rules.push(getListItem(rowTitle, currRule.image.src, true));
        }
        index += 1;
      });
    });

    return getTitleWithChildren(title, rules);
  };

  /**
   * Return the HTML for a legend based for a ArcGIS MapServer layer
   *
   * @param {string} title
   * @param {string} id
   * @returns {Promise<string>}
   */
  const getAGSJSONContent = async (title, id) => {
    const [json, resolvedMetadata] = await Promise.all([
      getArcGISLegendJSON(layer),
      getArcGISLayerMetadata(layer)
    ]);
    if (!json) {
      return getTitleWithIcon(title, '');
    }
    const resolvedId = resolvedMetadata?.id ?? id;
    const legendLayer = json.layers.find((l) => String(l.layerId) === String(resolvedId))
      || json.layers.find((l) => l.layerName === layer.get('title') || l.layerName === layer.get('name'))
      || json.layers.find((l) => +l.layerId === +id || l.layerName === id);
    if (!legendLayer) {
      return getTitleWithIcon(title, '');
    }
    const mapServerUrl = getArcGISMapServerUrl(getLegendSourceUrl(layer));
    const thematicStyle = (layer.get('thematicStyling') === true) ? viewer.getStyle(layer.get('styleName')) : undefined;
    const rules = legendLayer.legend.map((l, index) => {
      if (thematicStyle && thematicStyle[0]?.thematic[index]?.visible === false) {
        return '';
      }
      let iconUrl = '';
      if (l.imageData) {
        iconUrl = `data:${l.contentType};base64,${l.imageData}`;
      } else if (l.url?.startsWith('http')) {
        iconUrl = l.url;
      } else if (l.url) {
        iconUrl = `${mapServerUrl}/${legendLayer.layerId}/images/${l.url}`;
      }
      return getListItem(l.label, iconUrl, true);
    });
    return getTitleWithChildren(title, rules);
  };

  return Component({
    async render() {
      const title = layer.get('title') || 'Titel saknas';
      let content = '';
      const style = viewer.getStyle(layer.get('styleName'));
      if (style && style[0] && (!style[0][0].extendedLegend)) {
        content = getStyleContent(title, style);
      } else {
        content = getTitleWithIcon(title, '');
        const lType = layer.get('type');
        if ((lType && lType.includes('AGS')) || getLegendServerType(layer, viewer) === 'ArcGIS') {
          content = await getAGSJSONContent(title, layer.get('id'));
        } else if (lType && lType.includes('WMS')) {
          content = await getWMSJSONContent(title);
        }
      }
      return `
          <li id="${this.getId()}" class="flex row align-center padding-left padding-right item legend-${layer.get('type')}">
            <div class="flex column">
              ${content}
            </div>
          </li>`;
    }
  });
};

const LayerRows = function LayerRows(options) {
  const {
    viewer
  } = options;

  return Component({
    async render() {
      const overlays = viewer.getLayers().filter((layer) => layer.get('group') !== 'background' && layer.get('group') !== 'none' && layer.get('visible'));
      const overlayEls = [];

      overlays.forEach((layer) => {
        if (!layer.get('drawlayer')) {
          overlayEls.push(LayerRow({ layer, viewer }));
        }
      });
      const layerListCmp = Component({
        async render() {
          const rowPromises = overlayEls.map((item) => item.render());
          const rows = await Promise.all(rowPromises);
          return `<ul id="${this.getId()}" class="list">${rows.reverse().join('')}</ul>`;
        }
      });
      return `
        <div id="${this.getId()}" class="overflow-hidden" style="height: 100%;">
          <div class="flex column overflow-hidden width-100" style="width: 100%">
            ${await layerListCmp.render()}
          </div>
        </div>`;
    }
  });
};

export default function PrintLegend(options = {}) {
  const {
    viewer
  } = options;

  const setVisible = (display) => {
    document.getElementById('legendContainer').hidden = !display.showPrintLegend;
  };

  return Component({
    setVisible(display) {
      setVisible(display);
    },
    async render() {
      const overlaysCmp = LayerRows({
        viewer
      });

      return `
        <div id="legendContainer">
          <div class="control overflow-hidden flex row o-legend o-no-boxshadow">
            <div class="flex column overflow-hidden relative">
              ${await overlaysCmp.render()}
            </div>
          </div>
        </div>`;
    }
  });
}
