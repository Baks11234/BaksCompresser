// Simplified ANS (Asymmetric Numeral Systems) encoder
// Reference implementation for BAKS v2

export class ANSEncoder {
  private state: number = 0x10000; // Initial state
  private output: number[] = [];

  encode(symbol: number, frequency: number, totalFreq: number): void {
    // ANS encoding step
    // In full ANS, we'd use cumulative frequencies
    // This is a simplified version

    const slot = Math.floor((this.state / frequency) * totalFreq);
    this.state = (this.state % frequency) * totalFreq + slot;

    // Normalize state (output bits when state is too large)
    while (this.state >= 0x1000000) {
      this.output.push(this.state & 0xFF);
      this.state >>= 8;
    }
  }

  finish(): Uint8Array {
    // Flush remaining state
    while (this.state > 0) {
      this.output.push(this.state & 0xFF);
      this.state >>= 8;
    }

    return new Uint8Array(this.output);
  }
}

export class ANSDecoder {
  state: number;
  input: Uint8Array;
  position: number = 0;

  constructor(data: Uint8Array) {
    this.input = data;
    // Initialize state from the end of the input (ANS decodes backwards)
    this.state = 0x10000;
    this.position = data.length;
    
    // Read initial state bytes from the end
    const bytesToRead = Math.min(4, data.length);
    for (let i = 0; i < bytesToRead; i++) {
      if (this.position > 0) {
        this.position--;
        this.state = (this.state << 8) | data[this.position];
      }
    }
  }
}

// Frequency table builder
export function buildFrequencyTable(data: Uint8Array): Map<number, number> {
  const freq = new Map<number, number>();
  
  data.forEach(byte => {
    freq.set(byte, (freq.get(byte) || 0) + 1);
  });

  return freq;
}

export function encodeWithANS(data: Uint8Array): Uint8Array {
  const freqTable = buildFrequencyTable(data);
  const totalFreq = data.length;
  
  const encoder = new ANSEncoder();
  
  data.forEach(byte => {
    const frequency = freqTable.get(byte) || 1;
    encoder.encode(byte, frequency, totalFreq);
  });

  return encoder.finish();
}

export function decodeWithANS(encoded: Uint8Array, originalLength: number, freqTable: Map<number, number>): Uint8Array {
  // Calculate total frequency
  const totalFreq = Array.from(freqTable.values()).reduce((sum, freq) => sum + freq, 0) || originalLength;
  
  // Build cumulative frequency table for decoding
  const symbols = Array.from(freqTable.keys()).sort((a, b) => a - b);
  const cumFreq: number[] = [0];
  for (let i = 0; i < symbols.length; i++) {
    const freq = freqTable.get(symbols[i]) || 0;
    cumFreq.push(cumFreq[i] + freq);
  }

  const decoder = new ANSDecoder(encoded);
  const result = new Uint8Array(originalLength);

  // ANS decodes in reverse order - decode from end to beginning
  for (let i = originalLength - 1; i >= 0; i--) {
    // Get current slot
    const slot = decoder.state % totalFreq;
    
    // Find which symbol this slot corresponds to using cumulative frequencies
    let symbol = symbols[0] || 0;
    for (let j = 0; j < cumFreq.length - 1; j++) {
      if (slot >= cumFreq[j] && slot < cumFreq[j + 1]) {
        symbol = symbols[j];
        const frequency = freqTable.get(symbol) || 1;
        // Reverse the encoding operation
        const remainder = slot - cumFreq[j];
        decoder.state = Math.floor(decoder.state / totalFreq) * frequency + remainder;
        break;
      }
    }
    
    result[i] = symbol;
    
    // Refill state from input (reading backwards)
    while (decoder.state < 0x10000 && decoder.position > 0) {
      decoder.position--;
      decoder.state = (decoder.state << 8) | decoder.input[decoder.position];
    }
  }

  return result;
}

