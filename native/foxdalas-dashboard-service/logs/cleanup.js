'use strict';
require('./firewall').close().catch(error=>{console.error(error.message);process.exitCode=1;});
