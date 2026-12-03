import { validateProductionEnvironment } from '../src/lib/env';

const res = validateProductionEnvironment();
console.log(JSON.stringify(res, null, 2));
if (!res.valid) {
  process.exit(1);
}
