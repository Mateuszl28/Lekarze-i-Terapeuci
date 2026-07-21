const mapColumnNames = (originalName) => {
  const columnMap = {
    'Lp.': 'lp',
    'Nazwa Produktu Leczniczego': 'nazwaProduktuLeczniczego',
    'Nazwa powszechnie stosowana': 'nazwaPowszechnieStosowana',
    'Moc': 'moc',
    'Postać farmaceutyczna': 'postacFarmaceutyczna',
    'Nr pozwolenia': 'nrPozwolenia',
    'Ważność pozwolenia': 'waznoscPozwolenia',
    'Podmiot odpowiedzialny': 'podmiotOdpowiedzialny',
    'Kod ATC': 'kodATC',
    'Substancja czynna': 'substancjaCzynna',
    'Gatunki docelowe': 'gatunkiDocelowe',
    'Opakowanie - Zgody Prezesa': 'opakowanieZgodyPrezesa',
    'Kat. dost.': 'katDost',
    'Klas. PLW': 'klasPLW',
    'Numer GTIN': 'numerGTIN',
    'Numer EU': 'numerEU'
  };

  return columnMap[originalName] || originalName;
};

const parseDate = (excelDate) => {
  if (!excelDate) return null;

  try {
    if (typeof excelDate === 'number') {
      const utc_days = Math.floor(excelDate - 25569);
      const utc_value = utc_days * 86400;
      const date = new Date(utc_value * 1000);

      if (excelDate >= 60) {
        const correctedDate = new Date(date.getTime() - 86400000);
        return correctedDate;
      }
      return date;
    }

    const parsedDate = new Date(excelDate);
    return isNaN(parsedDate.getTime()) ? null : parsedDate;
  } catch (error) {
    console.warn('Date parsing error:', excelDate, error.message);
    return null;
  }
};

const processInBatches = async (data, batchSize, processBatch) => {
  const results = {
    success: 0,
    errors: 0,
    errorMessages: []
  };

  for (let i = 0; i < data.length; i += batchSize) {
    const batch = data.slice(i, i + batchSize);

    try {
      const batchResult = await processBatch(batch);
      results.success += batchResult.success || 0;
      results.errors += batchResult.errors || 0;

      if (batchResult.errorMessages) {
        results.errorMessages.push(...batchResult.errorMessages);
      }

      if (i % 10000 === 0 && i > 0) {
        console.log(`Processed ${i} of ${data.length} records`);
      }
    } catch (error) {
      console.error(`Batch processing error ${i}-${i + batchSize}:`, error.message);
      results.errors += batch.length;
      results.errorMessages.push(`Batch ${i}-${i + batchSize}: ${error.message}`);
    }

    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  return results;
};

const transformRowData = (rawData) => {
  const transformedData = rawData.map((row, index) => {
    const transformedRow = {};

    for (const [originalKey, value] of Object.entries(row)) {
      const mappedKey = mapColumnNames(originalKey);

      if (mappedKey === 'waznoscPozwolenia') {
        transformedRow[mappedKey] = parseDate(value);
      } else {
        transformedRow[mappedKey] = value !== undefined && value !== null ? value : '';
      }
    }

    if (!transformedRow.lp) {
      transformedRow.lp = index + 1;
    }

    return transformedRow;
  });

  const filteredData = transformedData.filter((row) => {
    const gatunek = row.gatunkiDocelowe || '';
    const isHumanMedicine = gatunek.trim() === '' || gatunek.toLowerCase() === 'ludzki';
    return isHumanMedicine;
  });

  console.log(`Filtered ${rawData.length} records to ${filteredData.length} human medicines`);

  return filteredData;
};

module.exports = {
  mapColumnNames,
  parseDate,
  processInBatches,
  transformRowData,
};
