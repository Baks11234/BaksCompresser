// Range Coder implementation for BAKS v2
// Alternative to ANS for entropic encoding

export class RangeEncoder {
  private low: number = 0;
  private range: number = 0xFFFFFFFF;
  private output: number[] = [];
  private pending: number = 0;

  encode(symbol: number, lowCount: number, highCount: number, totalCount: number): void {
    this.range = Math.floor((this.range * (highCount - lowCount)) / totalCount);
    this.low += Math.floor((this.range * lowCount) / totalCount);

    while (true) {
      if ((this.low ^ (this.low + this.range)) < 0x1000000) {
        if (this.range < 0x10000) {
          this.range = (0xFFFFFFFF - this.low) + 1;
        } else {
          break;
        }
      } else if (this.range < 0x100) {
        this.range = (0xFFFFFFFF - this.low) + 1;
      } else {
        break;
      }

      this.output.push(this.low >>> 24);
      this.low = (this.low << 8) & 0xFFFFFFFF;
      this.range <<= 8;
    }
  }

  finish(): Uint8Array {
    // Flush remaining bits
    for (let i = 0; i < 4; i++) {
      this.output.push((this.low >>> 24) & 0xFF);
      this.low = (this.low << 8) & 0xFFFFFFFF;
    }

    return new Uint8Array(this.output);
  }
}

export class RangeDecoder {
  private low: number = 0;
  private range: number = 0xFFFFFFFF;
  private code: number = 0;
  private input: Uint8Array;
  private position: number = 0;

  constructor(data: Uint8Array) {
    this.input = data;
    // Initialize code from first 4 bytes
    for (let i = 0; i < 4 && i < data.length; i++) {
      this.code = (this.code << 8) | data[i];
      this.position++;
    }
  }

  decode(lowCount: number, highCount: number, totalCount: number): number {
    this.range = Math.floor((this.range * (highCount - lowCount)) / totalCount);
    const offset = this.low + Math.floor((this.range * lowCount) / totalCount);
    
    let symbol = 0;
    if (this.code < offset) {
      symbol = 1; // Would determine actual symbol from cumulative frequencies
    }

    this.low = offset;

    while (true) {
      if ((this.low ^ (this.low + this.range)) < 0x1000000) {
        if (this.range < 0x10000) {
          this.range = (0xFFFFFFFF - this.low) + 1;
        } else {
          break;
        }
      } else if (this.range < 0x100) {
        this.range = (0xFFFFFFFF - this.low) + 1;
      } else {
        break;
      }

      this.code = ((this.code << 8) & 0xFFFFFFFF) | (this.position < this.input.length ? this.input[this.position++] : 0);
      this.low = (this.low << 8) & 0xFFFFFFFF;
      this.range <<= 8;
    }

    return symbol;
  }
}

