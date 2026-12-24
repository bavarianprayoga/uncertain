import { forecast, trackRecord } from './model.js';

const model = { forecast, trackRecord };
onmessage = ({ data }) => postMessage(model[data.name](...data.args));
