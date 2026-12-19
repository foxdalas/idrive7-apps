#pragma once
#include <cstdint>
#include <stdexcept>
#include <vector>
using Bytes = std::vector<unsigned char>;
struct Edit { uint64_t offset; Bytes from, to, before; uint64_t address = 0; };

// Read and validate every region before writing any. Roll back to the actual
// pre-transaction state, including a mixed original/patched starting state.
// A partial write is included in rollback. The caller must keep threads frozen.
template<class Read, class Write>
void transaction(std::vector<Edit>& edits, bool overlay, Read read, Write write, bool& rollbackFailed) {
    rollbackFailed=false;
    for (auto& e: edits) {
        e.before=read(e.address,e.from.size());
        if(e.before!=e.from && e.before!=e.to) throw std::runtime_error("unknown memory bytes; no writes performed");
    }
    size_t attempted=0;
    try {
        for(auto& e:edits) {
            ++attempted; const auto& desired=overlay?e.to:e.from;
            if(e.before!=desired) write(e.address,desired);
        }
        for(auto& e:edits)
            if(read(e.address,e.from.size())!=(overlay?e.to:e.from)) throw std::runtime_error("memory readback mismatch");
    } catch(...) {
        while(attempted) {
            auto& e=edits[--attempted];
            try {
                write(e.address,e.before);
                if(read(e.address,e.before.size())!=e.before) throw std::runtime_error("rollback readback mismatch");
            } catch(...) { rollbackFailed=true; }
        }
        throw;
    }
}
