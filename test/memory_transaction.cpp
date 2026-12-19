#include "../patch/native/transaction.h"
#include <cassert>
#include <iostream>
#include <string>
int main() {
    for(int failure=0;failure<4;++failure) {
        Bytes memory{1,2,7,8}, initial=memory;
        std::vector<Edit> edits{{0,{1,2},{3,4},{},0},{2,{5,6},{7,8},{},2}};
        bool rollbackFailed=false; int writes=0,reads=0;
        auto read=[&](uint64_t at,size_t n) {
            ++reads;
            Bytes b(memory.begin()+at,memory.begin()+at+n);
            if(failure==2 && reads==3) b[0]=99; // readback mismatch
            return b;
        };
        auto write=[&](uint64_t at,const Bytes& b) {
            ++writes;
            if((failure==1 || failure==3) && writes==1) {
                memory[at]=b[0]; throw std::runtime_error("partial write");
            }
            if(failure==3 && writes>1) throw std::runtime_error("rollback write failure");
            std::copy(b.begin(),b.end(),memory.begin()+at);
        };
        try {
            transaction(edits,true,read,write,rollbackFailed);
            assert(failure==0); assert((memory==Bytes{3,4,7,8}));
            transaction(edits,false,read,write,rollbackFailed);
            assert((memory==Bytes{1,2,5,6}));
        } catch(const std::exception&) {
            assert(failure!=0);
            if(failure==3) assert(rollbackFailed);
            else { assert(!rollbackFailed); assert(memory==initial); }
        }
    }
    Bytes memory{1,2,99,8}; int writes=0; bool failed=false;
    std::vector<Edit> edits{{0,{1,2},{3,4},{},0},{2,{5,6},{7,8},{},2}};
    try {
        transaction(edits,true,[&](uint64_t at,size_t n){return Bytes(memory.begin()+at,memory.begin()+at+n);},
            [&](uint64_t,const Bytes&){++writes;},failed);
        assert(false);
    } catch(const std::exception&) { assert(writes==0); }
    std::cout << "Memory transaction: mixed state, revert, partial writes, readback failure, rollback failure and preflight passed\n";
}
