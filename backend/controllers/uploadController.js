const xlsx = require('xlsx');
const ReceptomatProduct = require('../models/ReceptomatProduct');
const { transformRowData, processInBatches } = require('../utils/helpers');

const uploadXlsx = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'No file in request'
      });
    }

    console.log('Starting file processing...');

    const workbook = xlsx.read(req.file.buffer, {
      type: 'buffer',
      cellDates: true,
      cellNF: false,
      cellText: false
    });

    const worksheet = workbook.Sheets[workbook.SheetNames[0]];

    const rawData = xlsx.utils.sheet_to_json(worksheet, {
      defval: '',
      raw: false
    });

    console.log(`Loaded ${rawData.length} data rows`);

    if (rawData.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'File contains no data'
      });
    }

    const transformedData = transformRowData(rawData);

    console.log('Clearing old collection...');
    await ReceptomatProduct.deleteMany({});

    const BATCH_SIZE = 500;

    const results = await processInBatches(transformedData, BATCH_SIZE, async (batch) => {
      try {
        const validBatch = batch.filter(
          (item) => item.nazwaProduktuLeczniczego && item.nazwaProduktuLeczniczego.trim()
        );

        if (validBatch.length === 0) {
          return {
            success: 0,
            errors: batch.length,
            errorMessages: ['Batch: all records missing product name']
          };
        }

        const result = await ReceptomatProduct.insertMany(validBatch, {
          ordered: false,
          rawResult: false
        });

        return {
          success: result.length,
          errors: batch.length - result.length
        };
      } catch (error) {
        if (error.code === 11000) {
          console.warn('Duplicates in batch:', error.message);
          return {
            success: 0,
            errors: batch.length,
            errorMessages: ['Batch: duplicate error']
          };
        }
        throw error;
      }
    });

    console.log('Import completed:', results);

    console.log('Creating indexes...');
    await ReceptomatProduct.createIndexes();

    res.json({
      success: true,
      message: `Successfully imported ${results.success} records`,
      summary: {
        totalRows: rawData.length,
        imported: results.success,
        failed: results.errors,
        ...(results.errorMessages.length > 0 && {
          sampleErrors: results.errorMessages.slice(0, 5)
        })
      }
    });
  } catch (error) {
    console.error('File processing error:', error);
    res.status(500).json({
      success: false,
      message: 'Error processing file',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
};

const getProductById = async (req, res) => {
  try {
    const { id } = req.params;

    if (!id) {
      return res.status(400).json({
        success: false,
        message: 'Product ID is required'
      });
    }

    const product = await ReceptomatProduct.findById(id).lean();

    if (!product) {
      return res.status(404).json({
        success: false,
        message: 'Product not found'
      });
    }

    res.json({
      success: true,
      data: product
    });
  } catch (error) {
    console.error('Get product by ID error:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching product',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
};

const searchAutocomplete = async (req, res) => {
  try {
    const { query, limit = 4, field = 'all' } = req.query;

    if (!query || query.trim().length < 2) {
      return res.status(400).json({
        success: false,
        message: 'Search query must be at least 2 characters'
      });
    }

    const searchLimit = Math.min(parseInt(limit), 20);
    const searchRegex = new RegExp(query.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

    let searchQuery = {};
    let searchFields = [];

    switch (field) {
      case 'name':
        searchFields = ['nazwaProduktuLeczniczego', 'nazwaPowszechnieStosowana'];
        break;
      case 'substance':
        searchFields = ['substancjaCzynna'];
        break;
      case 'atc':
        searchFields = ['kodATC'];
        break;
      case 'all':
      default:
        searchFields = [
          'nazwaProduktuLeczniczego',
          'nazwaPowszechnieStosowana',
          'substancjaCzynna',
          'kodATC'
        ];
    }

    if (searchFields.length > 1) {
      searchQuery.$or = searchFields.map((f) => ({ [f]: searchRegex }));
    } else {
      searchQuery[searchFields[0]] = searchRegex;
    }

    const results = await ReceptomatProduct.aggregate([
      { $match: searchQuery },
      {
        $addFields: {
          score: {
            $add: [
              {
                $cond: [
                  {
                    $regexMatch: {
                      input: '$nazwaProduktuLeczniczego',
                      regex: new RegExp(`^${query.trim()}`, 'i')
                    }
                  },
                  100,
                  0
                ]
              },
              {
                $cond: [
                  { $regexMatch: { input: '$nazwaProduktuLeczniczego', regex: searchRegex } },
                  50,
                  0
                ]
              },
              {
                $cond: [
                  { $regexMatch: { input: '$nazwaPowszechnieStosowana', regex: searchRegex } },
                  40,
                  0
                ]
              },
              {
                $cond: [
                  { $regexMatch: { input: '$substancjaCzynna', regex: searchRegex } },
                  30,
                  0
                ]
              },
              { $subtract: [100, { $strLenCP: '$nazwaProduktuLeczniczego' }] }
            ]
          }
        }
      },
      { $sort: { score: -1, nazwaProduktuLeczniczego: 1 } },
      { $limit: searchLimit },
      {
        $project: {
          _id: 0,
          id: '$_id',
          nazwa: '$nazwaProduktuLeczniczego',
          nazwaPowszechnieStosowana: 1,
          moc: 1,
          postacFarmaceutyczna: 1,
          substancjaCzynna: 1,
          kodATC: 1,
          katDost: 1,
          suggestion: {
            $concat: [
              '$nazwaProduktuLeczniczego',
              {
                $cond: [
                  { $and: ['$moc', { $ne: ['$moc', ''] }] },
                  { $concat: [' (', '$moc', ')'] },
                  ''
                ]
              },
              {
                $cond: [
                  { $and: ['$postacFarmaceutyczna', { $ne: ['$postacFarmaceutyczna', ''] }] },
                  { $concat: [', ', '$postacFarmaceutyczna'] },
                  ''
                ]
              }
            ]
          }
        }
      }
    ]);

    res.json({
      success: true,
      query: query.trim(),
      field,
      count: results.length,
      results
    });
  } catch (error) {
    console.error('Autocomplete search error:', error);
    res.status(500).json({
      success: false,
      message: 'Search error',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
};

const getProducts = async (req, res) => {
  try {
    const { search, page = 1, limit = 50, kodATC, substancjaCzynna } = req.query;

    const skip = (page - 1) * limit;
    const query = {};

    if (search) {
      query.$or = [
        { nazwaProduktuLeczniczego: { $regex: search, $options: 'i' } },
        { nazwaPowszechnieStosowana: { $regex: search, $options: 'i' } },
        { substancjaCzynna: { $regex: search, $options: 'i' } }
      ];
    }

    if (kodATC) {
      query.kodATC = { $regex: `^${kodATC}`, $options: 'i' };
    }

    if (substancjaCzynna) {
      query.substancjaCzynna = { $regex: substancjaCzynna, $options: 'i' };
    }

    const [products, total] = await Promise.all([
      ReceptomatProduct.find(query)
        .select(
          'nazwaProduktuLeczniczego nazwaPowszechnieStosowana moc postacFarmaceutyczna kodATC substancjaCzynna katDost'
        )
        .skip(skip)
        .limit(parseInt(limit))
        .lean(),
      ReceptomatProduct.countDocuments(query)
    ]);

    res.json({
      success: true,
      data: products,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total,
        pages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    console.error('Get products error:', error);
    res.status(500).json({
      success: false,
      message: 'Error fetching products',
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
};

module.exports = {
  uploadXlsx,
  getProductById,
  searchAutocomplete,
  getProducts,
};
