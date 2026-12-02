const { merge } = require('webpack-merge');
const common = require('./webpack.common');

module.exports = merge(common, {
  output: {
    publicPath: '/js',
    filename: 'origo.js',
    library: {
      type: 'var',
      export: 'default',
      name: 'Origo'
    }
  },
  devServer: {
    static: {
      directory: './'
    },
    port: 9966,
    proxy: [
      {
        context: ['/qgisserver-shared'],
        target: 'https://kartor.kristianstad.se',
        secure: false, 
        changeOrigin: true,
      }
    ],
    proxy: [
      {
        context: ['/geoserver'],
        target: 'https://karta.eskilstuna.se',
        changeOrigin: true,
        secure: false
      }
    ], 
    proxy: [
      {
        context: ['/origo'],
        target: 'https://mullsjo.karta.sweco.se',
        changeOrigin: true,
        secure: false
      }
    ]  
  },
  devtool: 'eval-cheap-source-map'
});
