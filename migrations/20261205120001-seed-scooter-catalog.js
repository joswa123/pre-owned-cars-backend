'use strict';

const { runScooterCatalogSeed } = require('../seeders/20261203120001-seed-scooter-catalog');

module.exports = {
  up: async (queryInterface) => {
    await runScooterCatalogSeed(queryInterface.sequelize);
  },

  down: async () => {
    // Catalog reference seed migration; non-destructive rollback.
  },
};
