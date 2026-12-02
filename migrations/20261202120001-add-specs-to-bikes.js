'use strict';

module.exports = {
  up: async (queryInterface, Sequelize) => {
    const info = await queryInterface.describeTable('bikes');

    if (!info.engine_capacity_cc) {
      await queryInterface.addColumn('bikes', 'engine_capacity_cc', {
        type: Sequelize.INTEGER,
        allowNull: true,
        defaultValue: null,
      });
    }

    if (!info.mileage_kmpl) {
      await queryInterface.addColumn('bikes', 'mileage_kmpl', {
        type: Sequelize.DECIMAL(5, 2),
        allowNull: true,
        defaultValue: null,
      });
    }

    if (!info.body_type) {
      await queryInterface.addColumn('bikes', 'body_type', {
        type: Sequelize.STRING(60),
        allowNull: true,
        defaultValue: null,
      });
    }
  },

  down: async (queryInterface) => {
    const info = await queryInterface.describeTable('bikes');

    if (info.body_type) {
      await queryInterface.removeColumn('bikes', 'body_type');
    }
    if (info.mileage_kmpl) {
      await queryInterface.removeColumn('bikes', 'mileage_kmpl');
    }
    if (info.engine_capacity_cc) {
      await queryInterface.removeColumn('bikes', 'engine_capacity_cc');
    }
  },
};
