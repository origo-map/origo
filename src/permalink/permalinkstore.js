import urlparser from '../utils/urlparser';
import getFeatureInfo from '../getfeatureinfo';

let getPin;
const permalinkStore = {};
const additionalMapStateParams = {};

permalinkStore.getSaveLayers = function getSaveLayers(layers, viewer) {
  const saveLayers = [];
  layers.forEach((layer) => {
    // Secure (padlocked) layers are not accessible for the current user and therefore never visible anyway.
    // Leave them out to avoid confusion and to prevent errors when trying to access their properties.
    if (layer.get('secure')) return;
    const saveLayer = {};
    const activeThemes = [];
    function getActiveThemes(style) {
      for (let i = 0; i < style.length; i += 1) {
        if (style[i][0].visible !== false) {
          activeThemes.push(style[i][0].id || style[i][0].name || style[i][0].label);
        }
      }
    }
    saveLayer.v = layer.getVisible() === true ? 1 : 0;
    saveLayer.s = layer.get('legend') === true ? 1 : 0;
    saveLayer.o = Number(layer.get('opacity')) * 100;
    // only get active themes when thematicStyling is true
    if (layer.get('thematicStyling')) {
      const styleName = layer.get('styleName');
      let style = viewer.getStyles()[styleName];
      if (layer.get('type') !== 'WMS') {
        getActiveThemes(style);
      } else if (layer.get('type') === 'WMS' && layer.get('hasThemeLegend')) {
        style = viewer.getStyles()[styleName][0].thematic.map(obj => [obj]);
        getActiveThemes(style);
      }
      saveLayer.th = activeThemes.join('~');
    }
    // Only save expanded state when it has been set in the config or by the user, to keep the link short
    if (layer.get('expanded') !== undefined) saveLayer.expLeg = layer.get('expanded') ? 1 : 0;
    // Only get style for layer styles that have changed
    if (layer.get('defaultStyle') && layer.get('defaultStyle') !== layer.get('styleName')) saveLayer.sn = layer.get('altStyleIndex');
    if (saveLayer.s || saveLayer.v) {
      saveLayer.name = layer.get('name');
      if (saveLayer.name !== 'measure' && !layer.get('drawlayer')) {
        saveLayers.push(urlparser.stringify(saveLayer, {
          topmost: 'name'
        }));
      }
    }
  });
  return saveLayers;
};

function getWmsSelection(selectedItem, viewer) {
  const layer = selectedItem.getLayer();
  const feature = selectedItem.getFeature();

  if (
    !layer
    || !feature
    || layer.get('type') !== 'WMS'
  ) {
    return null;
  }

  const coordinate = getFeatureInfo.getWmsCoordinate(layer, feature);
  const featureId = feature.getId();

  if (
    !Array.isArray(coordinate)
    || coordinate.length !== 2
    || featureId === undefined
    || featureId === null
  ) {
    return null;
  }

  const units = viewer.getProjection().getUnits();
  const round = units === 'degrees'
    ? v => Number(v.toFixed(6))
    : v => Math.round(v);
  const normalizedCoordinate = coordinate.map(v => round(Number(v)));

  if (
    !Number.isFinite(normalizedCoordinate[0])
    || !Number.isFinite(normalizedCoordinate[1])
  ) {
    return null;
  }

  return {
    layer: layer.get('name'),
    featureId: String(featureId),
    coordinate: normalizedCoordinate
  };
}

function getWmsSelections(viewer) {
  const items = viewer.getSelectionManager().getSelectedItems().getArray();
  if (items.length > 0) {
    return items.map((s) => getWmsSelection(s, viewer)).filter(Boolean);
  }

  const { feature, layer } = viewer.getFeatureinfo().getSelectedFeatureAndLayer();
  if (!feature || !layer || typeof layer === 'string') {
    return [];
  }

  const sel = getWmsSelection({ getFeature: () => feature, getLayer: () => layer }, viewer);
  return sel ? [sel] : [];
}

permalinkStore.getState = function getState(viewer, isExtended) {
  const state = {};
  const view = viewer.getMap().getView();
  const layers = viewer.getLayers();
  const featureinfo = viewer.getFeatureinfo();
  const type = featureinfo.getSelection().type;
  getPin = featureinfo.getPin;
  state.layers = permalinkStore.getSaveLayers(layers, viewer);
  state.center = view.getCenter().map(coord => Math.round(coord)).join();
  state.zoom = view.getZoom().toString();

  const legend = viewer.getControlByName('legend');
  if (legend) {
    const legendState = [];
    if (legend.getState().expanded) legendState.push('expanded');
    if (legend.getState().visibleLayersViewActive) legendState.push('visibleLayersViewActive');
    state.legend = legendState.join(',');
  }

  if (isExtended) {
    state.controls = {};
    const draw = viewer.getControlByName('draw');
    const measure = viewer.getControlByName('measure');
    state.controls = {};
    if (draw) {
      state.controls.draw = draw.getState();
    }
    if (measure) {
      state.controls.measure = measure.getState();
    }
  }

  if (featureinfo.getSelection().id && (type === 'AGS_FEATURE' || type === 'WFS' || type === 'GEOJSON' || type === 'TOPOJSON')) {
    state.feature = featureinfo.getSelection().id;
  } else {
    const selectedItems = viewer.getSelectionManager().getSelectedItems().getArray();
    if (selectedItems.length > 0) {
      const layer = selectedItems[0].getLayer();
      const layerType = layer.get('type');
      const layerName = layer.get('name');
      if (layerType === 'AGS_FEATURE' || layerType === 'WFS' || layerType === 'GEOJSON' || layerType === 'TOPOJSON') {
        const id = selectedItems[0].getId() || selectedItems[0].ol_uid;
        if (layerType === 'WFS') {
          const idSuffix = id.substring(id.lastIndexOf('.') + 1, id.length);
          state.feature = `${layerName}.${idSuffix}`;
        } else if (layerType !== 'WFS') {
          state.feature = `${layerName}.${id}`;
        } else {
          state.feature = id;
        }
      }
    }
  }

  const wmsSelections = getWmsSelections(viewer);

  if (wmsSelections.length > 0) {
    state.wmsSelection = encodeURIComponent(JSON.stringify(wmsSelections));
  }

  if (getPin()) {
    state.pin = getPin().getGeometry().getCoordinates().map(coord => Math.round(coord))
      .join();
  }
  if (viewer.getMapName() && viewer.getMapName().indexOf('.') !== -1) {
    const lastPointIndex = viewer.getMapName().lastIndexOf('.');
    state.map = viewer.getMapName().substring(0, lastPointIndex);
  }

  Object.keys(additionalMapStateParams).forEach((key) => additionalMapStateParams[key](state));

  return state;
};

permalinkStore.getUrl = function getUrl(viewer) {
  const url = viewer.getUrl();
  return url;
};

permalinkStore.AddExternalParams = function AddExternalParams(key, callback) {
  if (!additionalMapStateParams[key]) additionalMapStateParams[key] = callback;
};

export default permalinkStore;
