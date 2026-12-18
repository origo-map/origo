import EsriJSON from 'ol/format/EsriJSON';
import BaseTileLayer from 'ol/layer/BaseTile';
import ImageLayer from 'ol/layer/Image';
import infoTemplates from './featureinfotemplates';
import maputils from './maputils';
import SelectedItem from './models/SelectedItem';

const isValidJSON = str => {
  try {
    JSON.parse(str);
    return true;
  } catch (e) {
    return false;
  }
};

/**
 * Factory method to create a SelectedItem instance. Note that this method is exposed in api.
 * Does not add async content (related tables and attachments). If you need async content use
 * SelectItem.createContentAsync afterwards.
 * @param {any} feature
 * @param {any} layer
 * @param {any} map
 * @param {any} groupLayers
 * @param {any} [localization]
 * @returns {SelectedItem}
 */
function createSelectedItem(feature, layer, map, groupLayers, localization) {
  // Above functions have no way of knowing whether the layer is part of a LayerGroup or not, therefore we need to check every layer against the groupLayers.
  const layerName = layer.get('name');
  let groupLayer;
  groupLayers.forEach((gl) => {
    const subLayers = gl.getLayers().getArray();
    const layerBelongsToGroup = subLayers.some((lyr) => lyr.get('name') === layerName);
    if (layerBelongsToGroup) {
      groupLayer = gl;
    }
  });

  let selectionGroup;
  let selectionGroupTitle;

  if (groupLayer) {
    selectionGroup = groupLayer.get('name');
    selectionGroupTitle = groupLayer.get('title');
  } else {
    selectionGroup = layer.get('name');
    selectionGroupTitle = layer.get('title');
  }

  return new SelectedItem(feature, layer, map, selectionGroup, selectionGroupTitle, localization);
}

async function getFeatureInfoUrl({
  coordinate,
  resolution,
  projection
}, layer, viewer, textHtmlHandler) {
  if (layer.get('infoFormat') === 'text/html') {
    const mapSource = viewer.getMapSource();
    const sourceName = layer.get('sourceName');
    const WMSServerType = mapSource[sourceName].type.toLowerCase();

    const supportedWMSServerTypes = ['geoserver'];

    if ((!WMSServerType) || (!supportedWMSServerTypes.includes(WMSServerType))) {
      return [];
    }
    // may be provided via featureinfo.js: addTextHtmlHandler(function) via viewer/api: getFeatureinfo()
    const htmlHandler = textHtmlHandler || function htmlHandler({ vendor, lyr, htmlDOM }) {
      if (vendor === 'geoserver') {
        const handleTag = lyr.get('htmlSeparator')?.toUpperCase() || null;
        if (handleTag) {
          return Array.from(htmlDOM.body.children).filter(child => child.tagName === handleTag);
        }
        return [htmlDOM];
      } return [];
    };

    infoTemplates.addFeatureinfotemplate('textHtml', attributes => attributes.textHtml);

    let json;
    if (!layer.get('htmlSeparator')) {
      json = {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: {
              type: 'Point',
              coordinates: coordinate
            },
            layerName: layer.get('name')
          }
        ]
      };
    } else {
      const jsonRequestParamObj = {
        INFO_FORMAT: 'application/json',
        FEATURE_COUNT: '20'
      };

      const jsonUrlString = layer.getSource().getFeatureInfoUrl(coordinate, resolution, projection, jsonRequestParamObj);
      const jsonResponse = await fetch(jsonUrlString, { method: 'GET' });
      json = await jsonResponse.json();
    }

    const featureCollection = maputils.geojsonToFeature(json);

    const textFeatureInfoUrlString = layer.getSource().getFeatureInfoUrl(coordinate, resolution, projection, {
      INFO_FORMAT: 'text/html',
      FEATURE_COUNT: '20'
    });

    const htmlResponse = await fetch(textFeatureInfoUrlString, { method: 'GET' });
    const html = await htmlResponse.text();
    const htmlDOM = new DOMParser().parseFromString(html, 'text/html');

    const elementArray = htmlHandler({
      vendor: WMSServerType.toLowerCase(),
      lyr: layer,
      htmlDOM
    });

    if (elementArray[0]?.body?.children?.length === 0) return [];

    const features = elementArray.map((element, index) => {
      let feature;
      let htmlfeat;
      // case no htmlSeparator prop: show same dot geometry for all hits
      // and put the documentElement of the response within <html>
      if (!layer.get('htmlSeparator')) {
        feature = featureCollection[0];
        htmlfeat = `<html> ${element.documentElement.outerHTML} </html>`;
      } else {
        feature = featureCollection[index];
        htmlfeat = `<html> ${htmlDOM.head.outerHTML} <body> ${element.outerHTML} </body> </html>`;
      }
      feature.set('textHtml', htmlfeat);
      return feature;
    });
    layer.set('attributes', 'textHtml');
    return features;
  }

  if (layer.get('infoFormat') === 'application/geo+json' || layer.get('infoFormat') === 'application/geojson') {
    const infoFormat = layer.get('infoFormat');
    const formatArr = [...new Set([infoFormat, 'application/geo+json', 'application/geojson', 'application/json'])];
    let text;
    for (let i = 0; i < formatArr.length; i += 1) {
      const format = formatArr[i];
      const url = layer.getSource().getFeatureInfoUrl(coordinate, resolution, projection, {
        INFO_FORMAT: format,
        FEATURE_COUNT: '20'
      });
      // eslint-disable-next-line no-await-in-loop
      const result = await fetch(url, { method: 'GET' }).then((res) => res.text())
        .catch(error => console.error(error));
      if (isValidJSON(result)) {
        text = result;
        layer.set('infoFormat', format);
        break;
      }
    }
    let json = {};
    try {
      json = JSON.parse(text);
    } catch (error) {
      if (error instanceof SyntaxError) {
        json = JSON.parse(text.replaceAll('\\', '\\\\'));
      } else {
        console.error(error);
      }
    }
    if (json.features.length > 0) {
      const copyJson = json;
      copyJson.features.forEach((item, i) => {
        if (!item.geometry) {
          copyJson.features[i].geometry = { type: 'Point', coordinates: coordinate };
        }
      });
      const feature = maputils.geojsonToFeature(copyJson);
      return feature;
    }
    return [];
  }

  const url = layer.getSource().getFeatureInfoUrl(coordinate, resolution, projection, {
    INFO_FORMAT: 'application/json',
    FEATURE_COUNT: '20'
  });
  const res = await fetch(url, { method: 'GET' });
  const json = await res.json();
  return maputils.geojsonToFeature(json);
}

function getAGSIdentifyUrl({ layer, coordinate }, viewer) {
  const map = viewer.getMap();
  const projectionCode = viewer.getProjectionCode();
  const esriSrs = projectionCode.split(':').pop();
  const layerId = layer.get('id');
  const source = viewer.getMapSource()[layer.get('sourceName')];
  const serverUrl = source.url;
  const esrijsonFormat = new EsriJSON();
  const size = map.getSize();
  const tolerance = 'tolerance' in source ? source.tolerance.toString() : 5;
  const extent = map.getView().calculateExtent(size);

  const url = [`${serverUrl}`,
    '/identify?f=json',
    '&returnGeometry=true',
    '&geometryType=esriGeometryPoint',
    `&sr=${esriSrs}`,
    `&geometry=${coordinate}`,
    '&outFields=*',
    '&geometryPrecision=2',
    `&tolerance=${tolerance}`,
    `&layers=all:${layerId}`,
    `&mapExtent=${extent}`,
    `&imageDisplay=${size},96`].join('');
  return fetch(url, { type: 'GET', dataType: 'jsonp' }).then((res) => {
    if (res.error) {
      return [];
    }
    return res.json();
  }).then((json) => {
    const obj = {};
    obj.features = json.results;
    const features = esrijsonFormat.readFeatures(obj, {
      featureProjection: viewer.getProjection()
    });
    return features;
  }).catch(error => console.error(error));
}

function getGetFeatureInfoRequest({ layer, coordinate }, viewer, textHtmlHandler) {
  const layerType = layer.get('type');
  const obj = {};
  const projection = viewer.getProjection();
  const resolution = viewer.getMap().getView().getResolution();
  obj.layer = layer.get('name');

  switch (layerType) {
    case 'WMTS':
      if (layer.get('featureinfoLayer')) {
        const featureinfoLayerName = layer.get('featureinfoLayer');
        const featureinfoLayer = viewer.getLayer(featureinfoLayerName);
        return getGetFeatureInfoRequest({ layer: featureinfoLayer, coordinate }, viewer);
      }
      break;
    case 'WMS':
      if (layer.get('featureinfoLayer')) {
        const featureinfoLayerName = layer.get('featureinfoLayer');
        const featureinfoLayer = viewer.getLayer(featureinfoLayerName);
        return getGetFeatureInfoRequest({ layer: featureinfoLayer, coordinate }, viewer);
      }
      obj.cb = 'GEOJSON';
      obj.fn = getFeatureInfoUrl({ coordinate, resolution, projection }, layer, viewer, textHtmlHandler);
      return obj;
    case 'AGS_TILE':
      if (layer.get('featureinfoLayer')) {
        const featureinfoLayerName = layer.get('featureinfoLayer');
        const featureinfoLayer = viewer.getLayer(featureinfoLayerName);
        return getGetFeatureInfoRequest({ layer: featureinfoLayer, coordinate }, viewer);
      }
      obj.fn = getAGSIdentifyUrl({ layer, coordinate }, viewer);
      return obj;
    default:
      return null;
  }

  return null;
}

function getFeatureInfoRequests({
  coordinate,
  pixel,
  layers
}, viewer, textHtmlHandler) {
  const imageFeatureInfoMode = viewer.getViewerOptions().featureinfoOptions.imageFeatureInfoMode || 'pixel';
  const requests = [];
  let queryableLayers;
  if (layers) {
    queryableLayers = layers;
  } else {
    queryableLayers = viewer.getLayersByProperty('queryable', true)
      // No need to query layers that are not active unless the imageFeatureInfoMode is `always`
      .filter((layer) => layer.get('visible') || ((layer.get('imageFeatureInfoMode') && layer.get('imageFeatureInfoMode') === 'always')) || (!layer.get('imageFeatureInfoMode') && imageFeatureInfoMode === 'always'));
    const layerGroups = viewer.getGroupLayers();
    layerGroups.forEach(layerGroup => {
      if (layerGroup.get('visible')) {
        layerGroup.getLayersArray().forEach(layer => {
          if ((layer.get('queryable'))) {
            queryableLayers.push(layer);
          }
        });
      } else {
        layerGroup.getLayersArray().forEach(layer => {
          if (layer.get('queryable') && ((layer.get('imageFeatureInfoMode') && layer.get('imageFeatureInfoMode') === 'always') || (!layer.get('imageFeatureInfoMode') && imageFeatureInfoMode === 'always'))) {
            queryableLayers.push(layer);
          }
        });
      }
    });
  }

  const imageLayers = queryableLayers.filter((layer, index, self) => {
    // Only include each layer/featureinfoLayer once
    const firstInstance = self.map((infoLayer) => infoLayer.get('featureinfoLayer') || infoLayer.get('name'))
      .indexOf(layer.get('featureinfoLayer') || layer.get('name')) === index;
    return firstInstance && (layer instanceof BaseTileLayer || layer instanceof ImageLayer);
  });
  imageLayers.forEach(layer => {
    let item;
    let imageInfoMode;

    if (layer.get('imageFeatureInfoMode')) {
      imageInfoMode = layer.get('imageFeatureInfoMode');
    } else imageInfoMode = imageFeatureInfoMode;

    if (imageInfoMode === 'pixel') {
      const pixelVal = layer.getData(pixel);
      if (pixelVal instanceof Uint8ClampedArray && pixelVal[3] > 0) {
        item = getGetFeatureInfoRequest({ layer, coordinate }, viewer, textHtmlHandler);
      }
    } else if ((imageInfoMode === 'visible') && (layer.get('visible') === true)) {
      item = getGetFeatureInfoRequest({ layer, coordinate }, viewer, textHtmlHandler);
    } else if (imageInfoMode === 'always') {
      item = getGetFeatureInfoRequest({ layer, coordinate }, viewer, textHtmlHandler);
    }
    if (item) {
      requests.push(item);
    }
  });
  return requests;
}

const wmsCoordinates = new Map();

function wmsKey(layer, feature) {
  const id = feature?.getId();
  return layer && id != null ? `${layer.get('name')}|${id}` : undefined;
}

function setWmsCoordinate(layer, feature, coordinate) {
  const key = wmsKey(layer, feature);
  if (key) wmsCoordinates.set(key, coordinate.slice(0, 2));
}

function getWmsCoordinate(layer, feature) {
  const key = wmsKey(layer, feature);
  return key ? wmsCoordinates.get(key) : undefined;
}

async function getFeaturesFromRemote(requestOptions, viewer, textHtmlHandler) {
  const requestResult = [];
  const requests = getFeatureInfoRequests(requestOptions, viewer, textHtmlHandler);
  const featureInfoPromises = requests.map((request) => request.fn);
  const featureInfoPromisesResults = await Promise.allSettled(featureInfoPromises);

  featureInfoPromisesResults.forEach((result, i) => {
    const layer = viewer.getLayer(requests[i].layer);
    if (result.status === 'fulfilled' && result.value) {
      const groupLayers = viewer.getGroupLayers();
      const map = viewer.getMap();
      result.value.forEach((feature) => {
        if (layer.get('type') === 'WMS' && requestOptions.coordinate) {
          setWmsCoordinate(layer, feature, requestOptions.coordinate);
        }

        const si = createSelectedItem(
          feature,
          layer,
          map,
          groupLayers
        );

        requestResult.push(si);
      });
    } else {
      console.warn(`GetFeatureInfo request failed for layer: ${layer.get('name')}`);
    }
  });

  return requestResult;
}

async function getWmsSelectionFromRemote(selections, viewer, textHtmlHandler) {
  const map = viewer.getMap();
  const results = await Promise.allSettled(selections.map(async (s) => {
    const layer = viewer.getLayer(s.layer);
    if (!layer || layer.get('type') !== 'WMS') {
      console.warn(`wmsSelection: layer "${s.layer}" not found or not WMS`);
      return [];
    }
    const coordinate = s.coordinate.map(Number);
    const resolution = map.getView().getResolution();
    const features = await getFeatureInfoUrl({ coordinate, resolution, projection: viewer.getProjection() }, layer, viewer, textHtmlHandler) || [];
    const matches = features.filter(f => String(f.getId()) === String(s.featureId));
    if (!matches.length) {
      console.warn(`wmsSelection: feature "${s.featureId}" not found in layer "${s.layer}" at ${s.coordinate}`);
    }
    return matches.map((f) => {
      setWmsCoordinate(layer, f, coordinate);
      return createSelectedItem(f, layer, map, viewer.getGroupLayers());
    });
  }));

  results
    .filter(r => r.status === 'rejected')
    .forEach(r => console.warn('wmsSelection: GetFeatureInfo request failed', r.reason));
  return results.filter(r => r.status === 'fulfilled').flatMap(r => r.value);
}

function getFeaturesAtPixel({
  clusterFeatureinfoLevel,
  coordinate,
  hitTolerance,
  map,
  pixel
}, viewer, localization) {
  const result = [];
  let cluster = false;
  const resolutions = map.getView().getResolutions();
  const groupLayers = viewer.getGroupLayers();
  map.forEachFeatureAtPixel(pixel, (feature, layer) => {
    let queryable = false;
    if (layer) {
      queryable = layer.get('queryable');
    }
    if (feature.get('features') && queryable) {
      // If cluster
      const collection = feature.get('features');
      if (collection.length > 1) {
        const zoom = map.getView().getZoom();
        const zoomLimit = clusterFeatureinfoLevel === -1 ? resolutions.length : zoom + clusterFeatureinfoLevel;
        if (zoomLimit < resolutions.length) {
          map.getView().setCenter(coordinate);
          map.getView().setZoom(zoom + 1);
          cluster = true;
          return true;
        }
        collection.forEach((f) => {
          const si = createSelectedItem(f, layer, map, groupLayers, localization);
          result.push(si);
        });
      } else if (collection.length === 1 && queryable) {
        const si = createSelectedItem(collection[0], layer, map, groupLayers, localization);
        result.push(si);
      }
    } else if (queryable) {
      const si = createSelectedItem(feature, layer, map, groupLayers, localization);
      result.push(si);
    }

    return false;
  }, {
    hitTolerance
  });

  if (cluster) {
    return false;
  }
  return result;
}

export default {
  createSelectedItem,
  getFeaturesFromRemote,
  getFeaturesAtPixel,
  getWmsSelectionFromRemote,
  getWmsCoordinate
};
