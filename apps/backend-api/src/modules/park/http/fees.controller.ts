// The cash handling fee, as a buyer or seller reads it once Park is chosen (design §7.7, T-094).
//
// Display only (C23): the fee is cash paid to the agent at pickup and Komtru never touches it. The numbers
// come from the fee file by the fee module (`config`), which park imports through its barrel.
import { cashHandlingFeeView } from '../../config/index.js';

export const cashHandlingFeeHandler = () => Promise.resolve(cashHandlingFeeView());
